/**
 * SuperLobster Operations Routes: System Status, Settings, Uptime, Audit, Backups (`/api/admin/*`)
 */

import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import type { RuntimeConfig } from '../config/storageConfig.js';
import type { DatabaseContext } from '../database/connection.js';
import type { AdminSessionGuard } from '../middleware/requireAdmin.js';
import type { ShardedBlobStore } from '../storage/blobStore.js';
import {
  listBackups,
  readSystemSettingBool,
  readSystemSettingInt,
  resolveBackupDir,
  runDatabaseBackup,
} from '../utils/backupManager.js';
import { handleRouteError, sendErr, sendOk } from '../utils/httpEnvelope.js';

const PatchSettingsSchema = z.object({
  allow_signups: z.boolean().optional(),
  default_user_quota_gb: z.number().int().min(1).max(10240).optional(),
  audit_retention_days: z.number().int().min(1).max(3650).optional(),
  uptime_retention_days: z.number().int().min(1).max(3650).optional(),
  backup_enabled: z.boolean().optional(),
  backup_interval_minutes: z.number().int().min(15).max(43200).optional(),
  backup_retention_count: z.number().int().min(1).max(100).optional(),
});

function fileSizeOrZero(filePath: string): number {
  try {
    return fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
  } catch {
    return 0;
  }
}

export function createAdminOpsRouter(
  config: RuntimeConfig,
  dbCtx: DatabaseContext,
  guard: AdminSessionGuard,
  blobStore: ShardedBlobStore,
): Router {
  const router = Router();
  router.use(guard.requireAdmin);

  const readAllSettings = () => ({
    allow_signups: readSystemSettingBool(dbCtx, 'allow_signups', true),
    default_user_quota_gb: readSystemSettingInt(dbCtx, 'default_user_quota_gb', 50, 1, 10240),
    audit_retention_days: readSystemSettingInt(dbCtx, 'audit_retention_days', 30, 1, 3650),
    uptime_retention_days: readSystemSettingInt(dbCtx, 'uptime_retention_days', 90, 1, 3650),
    backup_enabled: readSystemSettingBool(dbCtx, 'backup_enabled', false),
    backup_interval_minutes: readSystemSettingInt(dbCtx, 'backup_interval_minutes', 1440, 15, 43200),
    backup_retention_count: readSystemSettingInt(dbCtx, 'backup_retention_count', 7, 1, 100),
    disableSignupsEnforced: config.disableSignups,
  });

  router.get('/status', (_req, res) => {
    const counts = dbCtx.db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM users) AS user_count,
          (SELECT COUNT(*) FROM assets) AS asset_count,
          (SELECT COUNT(*) FROM albums) AS album_count,
          (SELECT COUNT(*) FROM lobster_keys WHERE revoked_at IS NULL) AS lobster_key_count,
          (SELECT COUNT(*) FROM invite_tokens WHERE expires_at > ?) AS pending_invites`,
      )
      .get(new Date().toISOString()) as {
      user_count: number;
      asset_count: number;
      album_count: number;
      lobster_key_count: number;
      pending_invites: number;
    };

    const blobStats = blobStore.getStorageStats();
    const backups = listBackups(config.dataDir);

    sendOk(res, {
      version: '0.1.0',
      nodeVersion: process.version,
      nodeEnv: config.nodeEnv,
      port: config.port,
      uptimeSeconds: Math.floor(process.uptime()),
      dataDir: config.dataDir,
      dbSizeBytes: fileSizeOrZero(path.join(config.dataDir, 'db.sqlite')),
      auditDbSizeBytes: fileSizeOrZero(path.join(config.dataDir, 'audit.sqlite')),
      counts: {
        users: counts.user_count,
        assets: counts.asset_count,
        albums: counts.album_count,
        activeLobsterKeys: counts.lobster_key_count,
        pendingInvites: counts.pending_invites,
      },
      blobStats,
      backupsCount: backups.length,
      lastBackupAt: backups[0]?.timestamp ?? null,
      guardrails: {
        zeroMl: true,
        streamProtocol: 'HC-STREAM-v1',
        metadataGuardEnabled: Boolean(config.dbEncryptionKey),
        disableSignupsEnforced: config.disableSignups,
        allowSignupsSetting: readSystemSettingBool(dbCtx, 'allow_signups', true),
        maxAssetBytes: config.maxAssetBytes,
        libraryQuotaBytes: config.libraryQuotaBytes,
        trustProxy: config.trustProxy,
      },
    });
  });

  router.get('/settings', (_req, res) => {
    sendOk(res, readAllSettings());
  });

  router.patch('/settings', (req, res) => {
    try {
      const updates = PatchSettingsSchema.parse(req.body ?? {});

      if (updates.allow_signups === true && config.disableSignups) {
        sendErr(
          res,
          409,
          'ENV_OVERRIDE_LOCKED',
          'DISABLE_SIGNUPS=true is enforced in .env. Update .env and restart the server to re-open public hatchbacks, or mint single-use invites in Lobsters.',
        );
        return;
      }

      const upsert = dbCtx.db.prepare(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      );
      const nowIso = new Date().toISOString();
      const changedKeys: string[] = [];

      const tx = dbCtx.db.transaction(() => {
        for (const [key, val] of Object.entries(updates)) {
          if (val === undefined) continue;
          upsert.run(key, String(val), nowIso);
          changedKeys.push(key);
        }
      });
      tx();

      if (changedKeys.length > 0) {
        dbCtx.logAudit({
          actorType: 'system',
          actorLabel: 'superlobster',
          action: 'ADMIN_SETTINGS_UPDATED',
          ipAddress: req.ip,
          detail: { keys: changedKeys.join(',') },
        });
      }

      sendOk(res, readAllSettings());
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/uptime', (_req, res) => {
    const rows = dbCtx.db
      .prepare('SELECT bucket_ms, status, recorded_at FROM uptime_buckets ORDER BY bucket_ms DESC LIMIT 120')
      .all() as Array<{ bucket_ms: number; status: string; recorded_at: string }>;

    sendOk(res, {
      processUptimeSeconds: Math.floor(process.uptime()),
      buckets: rows.map((r) => ({
        bucketMs: r.bucket_ms,
        status: r.status,
        recordedAt: r.recorded_at,
      })),
    });
  });

  router.get('/audit', (req, res) => {
    const limit = Math.min(200, Math.max(1, Number.parseInt(String(req.query.limit ?? '50'), 10) || 50));
    const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0);
    const actorFilter = typeof req.query.actorType === 'string' ? req.query.actorType.trim() : '';
    const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';

    const clauses: string[] = [];
    const params: unknown[] = [];

    if (actorFilter && ['human', 'agent', 'public', 'system'].includes(actorFilter)) {
      clauses.push('actor_type = ?');
      params.push(actorFilter);
    }
    if (actionFilter) {
      clauses.push('action LIKE ?');
      params.push(`%${actionFilter}%`);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

    const rows = dbCtx.auditDb
      .prepare(
        `SELECT id, timestamp, owner_uuid, actor_type, actor_label, action, target_id, ip_address, detail_json
         FROM audit_events
         ${whereSql}
         ORDER BY timestamp DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as Array<{
      id: string;
      timestamp: string;
      owner_uuid: string | null;
      actor_type: string;
      actor_label: string;
      action: string;
      target_id: string | null;
      ip_address: string;
      detail_json: string;
    }>;

    const totalRow = dbCtx.auditDb
      .prepare(`SELECT COUNT(*) AS total FROM audit_events ${whereSql}`)
      .get(...params) as { total: number };

    sendOk(res, {
      total: totalRow.total,
      events: rows.map((r) => ({
        id: r.id,
        timestamp: r.timestamp,
        ownerUuid: r.owner_uuid,
        actorType: r.actor_type,
        actorLabel: r.actor_label,
        action: r.action,
        targetId: r.target_id,
        ipAddress: r.ip_address,
        detail: r.detail_json,
      })),
    });
  });

  router.post('/backup', async (req, res) => {
    try {
      const entry = await runDatabaseBackup(config.dataDir, dbCtx, blobStore);
      dbCtx.logAudit({
        actorType: 'system',
        actorLabel: 'superlobster',
        action: 'ADMIN_BACKUP_CREATED',
        targetId: entry.stamp,
        ipAddress: req.ip,
        detail: {
          dbBytes: entry.dbBytes,
          auditBytes: entry.auditBytes,
        },
      });
      sendOk(res, entry, 201);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/backups', (_req, res) => {
    sendOk(res, {
      backupDir: resolveBackupDir(config.dataDir),
      backups: listBackups(config.dataDir),
    });
  });

  return router;
}
