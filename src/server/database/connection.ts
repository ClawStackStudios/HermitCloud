/**
 * Segregated SQLite Persistence Bedrock (`db.sqlite` + `audit.sqlite`)
 *
 * Enforces WAL journal mode, foreign keys, busy_timeout, idempotent `.up.sql`
 * schema migrations, and an isolated append-only redacted audit log.
 */

import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { generateUuid } from '../../lib/crypto/keyGen.js';

export interface AuditEntryInput {
  ownerUuid?: string | null;
  actorType: 'human' | 'agent' | 'public' | 'system';
  actorLabel?: string;
  action: string;
  targetId?: string | null;
  ipAddress?: string;
  detail?: Record<string, string | number | boolean | null>;
}

export interface DatabaseContext {
  db: Database.Database;
  auditDb: Database.Database;
  logAudit: (entry: AuditEntryInput) => void;
  close: () => void;
}

const REDACTED_DETAIL_KEYS = /key|token|secret|password|fek|exif|hash|filename|title/i;

function sanitizeAuditDetail(detail?: Record<string, string | number | boolean | null>): string {
  if (!detail) return '{}';
  const clean: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(detail)) {
    clean[k] = REDACTED_DETAIL_KEYS.test(k) ? '[REDACTED]' : v;
  }
  return JSON.stringify(clean);
}

function configureSqlitePragmas(conn: Database.Database): void {
  conn.pragma('journal_mode = WAL');
  conn.pragma('synchronous = NORMAL');
  conn.pragma('foreign_keys = ON');
  conn.pragma('busy_timeout = 5000');
}

function runMigrations(db: Database.Database, migrationsDir: string): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _hc_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`[Database] Migrations directory missing at ${migrationsDir}`);
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.up.sql'))
    .sort();

  const hasMigration = db.prepare('SELECT 1 FROM _hc_migrations WHERE name = ?');
  const recordMigration = db.prepare('INSERT INTO _hc_migrations (name, applied_at) VALUES (?, ?)');

  for (const file of files) {
    if (hasMigration.get(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const applyTx = db.transaction(() => {
      db.exec(sql);
      recordMigration.run(file, new Date().toISOString());
    });
    applyTx();
  }
}

function initAuditSchema(auditDb: Database.Database): void {
  auditDb.exec(`
    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      owner_uuid TEXT,
      actor_type TEXT NOT NULL,
      actor_label TEXT NOT NULL,
      action TEXT NOT NULL,
      target_id TEXT,
      ip_address TEXT NOT NULL,
      detail_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_events(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_owner ON audit_events(owner_uuid, timestamp DESC);
  `);
}

export function openDatabases(
  dataDir: string,
  migrationsDir: string = path.resolve(process.cwd(), 'migrations'),
): DatabaseContext {
  fs.mkdirSync(dataDir, { recursive: true });

  const dbPath = path.join(dataDir, 'db.sqlite');
  const auditPath = path.join(dataDir, 'audit.sqlite');

  const db = new Database(dbPath);
  const auditDb = new Database(auditPath);

  configureSqlitePragmas(db);
  configureSqlitePragmas(auditDb);

  runMigrations(db, migrationsDir);
  initAuditSchema(auditDb);

  const insertAudit = auditDb.prepare(`
    INSERT INTO audit_events (
      id, timestamp, owner_uuid, actor_type, actor_label, action, target_id, ip_address, detail_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const logAudit = (entry: AuditEntryInput): void => {
    try {
      insertAudit.run(
        generateUuid(),
        new Date().toISOString(),
        entry.ownerUuid ?? null,
        entry.actorType,
        entry.actorLabel ?? entry.actorType,
        entry.action,
        entry.targetId ?? null,
        entry.ipAddress ?? 'unknown',
        sanitizeAuditDetail(entry.detail),
      );
    } catch (err) {
      console.error('[Audit] Failed to append audit event:', err);
    }
  };

  const close = (): void => {
    db.close();
    auditDb.close();
  };

  return { db, auditDb, logAudit, close };
}
