/**
 * HermitCloud Backup Manager
 *
 * Performs online SQLite `.backup()` snapshots of `db.sqlite` + `audit.sqlite`,
 * writes a cryptographic SHA-256 + blob inventory manifest, sets `0600` permissions,
 * and rotates old snapshots. Encrypted media blobs live on the host volume under
 * `data/blobs/` and are intentionally excluded from HTTP downloads.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseContext } from '../database/connection.js';
import type { ShardedBlobStore } from '../storage/blobStore.js';

export interface BackupEntry {
  timestamp: string;
  stamp: string;
  dbFile: string;
  dbBytes: number;
  dbSha256: string;
  auditFile: string;
  auditBytes: number;
  auditSha256: string;
  manifestFile: string;
  blobInventory: {
    originalsCount: number;
    originalsBytes: number;
    thumbsCount: number;
    thumbsBytes: number;
  };
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return hash.digest('hex');
}

function formatStamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

export function resolveBackupDir(dataDir: string): string {
  const backupDir = path.join(dataDir, 'backups');
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  return backupDir;
}

export function readSystemSettingInt(
  dbCtx: DatabaseContext,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const row = dbCtx.db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  if (!row) return fallback;
  const parsed = Number.parseInt(row.value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function readSystemSettingBool(
  dbCtx: DatabaseContext,
  key: string,
  fallback: boolean,
): boolean {
  const row = dbCtx.db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  if (!row) return fallback;
  return row.value.trim().toLowerCase() === 'true';
}

export async function runDatabaseBackup(
  dataDir: string,
  dbCtx: DatabaseContext,
  blobStore: ShardedBlobStore,
  retentionCount?: number,
): Promise<BackupEntry> {
  const backupDir = resolveBackupDir(dataDir);
  const now = new Date();
  const stamp = formatStamp(now);
  const dbFile = `hermitcloud-${stamp}.sqlite`;
  const auditFile = `audit-${stamp}.sqlite`;
  const manifestFile = `manifest-${stamp}.json`;

  const dbDest = path.join(backupDir, dbFile);
  const auditDest = path.join(backupDir, auditFile);
  const manifestDest = path.join(backupDir, manifestFile);

  await dbCtx.db.backup(dbDest);
  await dbCtx.auditDb.backup(auditDest);

  try {
    fs.chmodSync(dbDest, 0o600);
    fs.chmodSync(auditDest, 0o600);
  } catch {
    // Some container filesystems ignore POSIX chmod
  }

  const entry: BackupEntry = {
    timestamp: now.toISOString(),
    stamp,
    dbFile,
    dbBytes: fs.statSync(dbDest).size,
    dbSha256: sha256File(dbDest),
    auditFile,
    auditBytes: fs.statSync(auditDest).size,
    auditSha256: sha256File(auditDest),
    manifestFile,
    blobInventory: blobStore.getStorageStats(),
  };

  fs.writeFileSync(manifestDest, JSON.stringify(entry, null, 2), { mode: 0o600 });

  const keep =
    retentionCount ?? readSystemSettingInt(dbCtx, 'backup_retention_count', 7, 1, 100);
  rotateBackups(dataDir, keep);

  return entry;
}

export function listBackups(dataDir: string): BackupEntry[] {
  const backupDir = path.join(dataDir, 'backups');
  if (!fs.existsSync(backupDir)) return [];

  const manifests = fs
    .readdirSync(backupDir)
    .filter((name) => name.startsWith('manifest-') && name.endsWith('.json'))
    .sort()
    .reverse();

  const entries: BackupEntry[] = [];
  for (const file of manifests) {
    try {
      const raw = fs.readFileSync(path.join(backupDir, file), 'utf8');
      entries.push(JSON.parse(raw) as BackupEntry);
    } catch {
      // Skip unreadable or partial manifests
    }
  }
  return entries;
}

export function rotateBackups(dataDir: string, retentionCount: number): number {
  const backupDir = path.join(dataDir, 'backups');
  if (!fs.existsSync(backupDir)) return 0;

  const entries = listBackups(dataDir);
  if (entries.length <= retentionCount) return 0;

  let removed = 0;
  for (const old of entries.slice(retentionCount)) {
    for (const rel of [old.manifestFile, old.dbFile, old.auditFile]) {
      const target = path.join(backupDir, rel);
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    }
    removed += 1;
  }
  return removed;
}

export function startBackupScheduler(
  dataDir: string,
  dbCtx: DatabaseContext,
  blobStore: ShardedBlobStore,
): () => void {
  let lastBackupAt = 0;
  let running = false;

  const tick = async () => {
    if (running) return;
    if (!readSystemSettingBool(dbCtx, 'backup_enabled', false)) return;
    const intervalMinutes = readSystemSettingInt(
      dbCtx,
      'backup_interval_minutes',
      1440,
      15,
      43200,
    );
    const intervalMs = intervalMinutes * 60 * 1000;
    if (Date.now() - lastBackupAt < intervalMs) return;

    running = true;
    try {
      await runDatabaseBackup(dataDir, dbCtx, blobStore);
      lastBackupAt = Date.now();
    } catch (err) {
      console.error('[BackupScheduler] Scheduled backup failed:', err);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    void tick();
  }, 60_000);
  timer.unref();

  return () => clearInterval(timer);
}
