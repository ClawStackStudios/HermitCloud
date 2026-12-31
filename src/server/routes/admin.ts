/**
 * SuperLobster Control-Plane Routes: Auth, Users & Single-Use Invites (`/api/admin/*`)
 *
 * Strictly zero-knowledge: exposes only structural account metadata (`uuid`, `username`,
 * asset/album counts, byte totals, quota) and never reads/exposes Layer-1 or Layer-2 payloads.
 */

import crypto from 'node:crypto';
import type { RequestHandler } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import type { RuntimeConfig } from '../config/storageConfig.js';
import type { DatabaseContext } from '../database/connection.js';
import { sha256NodeHex } from '../middleware/auth.js';
import type { AdminSessionGuard } from '../middleware/requireAdmin.js';
import type { ShardedBlobStore } from '../storage/blobStore.js';
import type { FieldCipher } from '../utils/fieldEncryption.js';
import { handleRouteError, sendErr, sendOk } from '../utils/httpEnvelope.js';
import { emitQuotaUpdated } from '../utils/notificationService.js';

const AdminLoginSchema = z.object({
  token: z.string().min(1).max(512),
});

const DeleteUserSchema = z.object({
  confirmUsername: z.string().min(1).max(64),
});

const CreateInviteSchema = z.object({
  label: z.string().trim().max(64).default(''),
  ttlHours: z.number().int().min(1).max(24 * 30).default(72),
});

const UpdateQuotaSchema = z.object({
  quotaBytes: z.number().int().min(1024 * 1024).max(100 * 1024 ** 4),
});

export function createAdminRouter(
  config: RuntimeConfig,
  dbCtx: DatabaseContext,
  guard: AdminSessionGuard,
  blobStore: ShardedBlobStore,
  adminAuthRateLimiter: RequestHandler,
  fieldCipher: FieldCipher | null = null,
): Router {
  const router = Router();

  router.post('/auth', adminAuthRateLimiter, (req, res) => {
    try {
      if (!guard.isEnabled()) {
        sendErr(
          res,
          503,
          'ADMIN_DISABLED',
          'SuperLobster control plane is sealed: configure a strong ADMIN_TOKEN (>= 16 chars) in .env.',
        );
        return;
      }

      const { token } = AdminLoginSchema.parse(req.body);
      if (!guard.verifyToken(token)) {
        dbCtx.logAudit({
          actorType: 'system',
          actorLabel: 'superlobster',
          action: 'ADMIN_AUTH_FAILED',
          ipAddress: req.ip,
        });
        sendErr(res, 401, 'ADMIN_UNAUTHORIZED', 'Invalid SuperLobster ADMIN_TOKEN.');
        return;
      }

      const { sessionId, expiresAt } = guard.createSession();
      guard.setSessionCookie(req, res, sessionId);
      dbCtx.logAudit({
        actorType: 'system',
        actorLabel: 'superlobster',
        action: 'ADMIN_AUTH_SUCCESS',
        ipAddress: req.ip,
      });

      sendOk(res, { authenticated: true, expiresAt });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/verify', guard.requireAdmin, (_req, res) => {
    sendOk(res, { authenticated: true });
  });

  router.post('/logout', (req, res) => {
    const sessionId = guard.extractSessionId(req);
    guard.destroySession(sessionId);
    guard.clearSessionCookie(req, res);
    dbCtx.logAudit({
      actorType: 'system',
      actorLabel: 'superlobster',
      action: 'ADMIN_LOGOUT',
      ipAddress: req.ip,
    });
    sendOk(res, { loggedOut: true });
  });

  router.get('/users', guard.requireAdmin, (_req, res) => {
    const rows = dbCtx.db
      .prepare(
        `
        SELECT
          u.uuid,
          u.username,
          u.quota_bytes,
          u.created_at,
          COALESCE(a.asset_count, 0) AS asset_count,
          COALESCE(a.bytes_used, 0) AS bytes_used,
          COALESCE(a.trashed_count, 0) AS trashed_count,
          COALESCE(al.album_count, 0) AS album_count
        FROM users u
        LEFT JOIN (
          SELECT
            owner_uuid,
            COUNT(*) AS asset_count,
            COALESCE(SUM(size_bytes), 0) AS bytes_used,
            SUM(CASE WHEN trashed_at IS NOT NULL THEN 1 ELSE 0 END) AS trashed_count
          FROM assets
          GROUP BY owner_uuid
        ) a ON a.owner_uuid = u.uuid
        LEFT JOIN (
          SELECT owner_uuid, COUNT(*) AS album_count FROM albums GROUP BY owner_uuid
        ) al ON al.owner_uuid = u.uuid
        ORDER BY u.created_at ASC
        `,
      )
      .all() as Array<{
      uuid: string;
      username: string;
      quota_bytes: number;
      created_at: string;
      asset_count: number;
      bytes_used: number;
      trashed_count: number;
      album_count: number;
    }>;

    const users = rows.map((row) => ({
      uuid: row.uuid,
      username: row.username,
      quotaBytes: row.quota_bytes,
      createdAt: row.created_at,
      assetCount: row.asset_count,
      bytesUsed: row.bytes_used,
      trashedCount: row.trashed_count,
      albumCount: row.album_count,
    }));

    const totalAssets = users.reduce((acc, u) => acc + u.assetCount, 0);
    const totalBytesUsed = users.reduce((acc, u) => acc + u.bytesUsed, 0);

    sendOk(res, {
      users,
      summary: {
        totalUsers: users.length,
        totalAssets,
        totalBytesUsed,
      },
    });
  });

  router.patch('/users/:uuid/quota', guard.requireAdmin, (req, res) => {
    try {
      const uuid = String(req.params.uuid);
      const { quotaBytes } = UpdateQuotaSchema.parse(req.body ?? {});
      const user = dbCtx.db
        .prepare('SELECT uuid, username, quota_bytes FROM users WHERE uuid = ?')
        .get(uuid) as { uuid: string; username: string; quota_bytes: number } | undefined;

      if (!user) {
        sendErr(res, 404, 'NOT_FOUND', 'User identity not found');
        return;
      }

      if (user.quota_bytes === quotaBytes) {
        sendOk(res, { uuid, username: user.username, quotaBytes });
        return;
      }

      dbCtx.db.prepare('UPDATE users SET quota_bytes = ? WHERE uuid = ?').run(quotaBytes, uuid);
      dbCtx.logAudit({
        ownerUuid: uuid,
        actorType: 'system',
        actorLabel: 'superlobster',
        action: 'ADMIN_USER_QUOTA_UPDATED',
        targetId: uuid,
        ipAddress: req.ip,
        detail: { previousQuotaBytes: user.quota_bytes, newQuotaBytes: quotaBytes },
      });
      emitQuotaUpdated(dbCtx, fieldCipher, {
        ownerUuid: uuid,
        previousQuotaBytes: user.quota_bytes,
        newQuotaBytes: quotaBytes,
      });

      sendOk(res, { uuid, username: user.username, quotaBytes });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/users/:uuid', guard.requireAdmin, (req, res) => {
    try {
      const uuid = String(req.params.uuid);
      const { confirmUsername } = DeleteUserSchema.parse(req.body);

      const user = dbCtx.db
        .prepare('SELECT uuid, username FROM users WHERE uuid = ?')
        .get(uuid) as { uuid: string; username: string } | undefined;

      if (!user) {
        sendErr(res, 404, 'NOT_FOUND', 'User identity not found');
        return;
      }

      if (confirmUsername !== user.username) {
        sendErr(
          res,
          400,
          'CONFIRMATION_MISMATCH',
          'Confirmation username does not match the selected account.',
        );
        return;
      }

      const blobs = dbCtx.db
        .prepare('SELECT orig_blob_id, thumb_blob_id FROM assets WHERE owner_uuid = ?')
        .all(uuid) as Array<{ orig_blob_id: string; thumb_blob_id: string }>;

      const deleteTx = dbCtx.db.transaction(() => {
        dbCtx.db.prepare('DELETE FROM users WHERE uuid = ?').run(uuid);
      });
      deleteTx();

      let unlinkedBlobs = 0;
      for (const blob of blobs) {
        blobStore.deleteBlobIfExists('originals', blob.orig_blob_id);
        blobStore.deleteBlobIfExists('thumbs', blob.thumb_blob_id);
        unlinkedBlobs += 2;
      }

      dbCtx.logAudit({
        ownerUuid: uuid,
        actorType: 'system',
        actorLabel: 'superlobster',
        action: 'ADMIN_USER_DELETED',
        targetId: uuid,
        ipAddress: req.ip,
        detail: {
          username: user.username,
          assetCount: blobs.length,
          unlinkedBlobs,
        },
      });

      sendOk(res, {
        deletedUuid: uuid,
        username: user.username,
        deletedAssets: blobs.length,
        reclaimedBlobs: unlinkedBlobs,
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/invites', guard.requireAdmin, (_req, res) => {
    const nowIso = new Date().toISOString();
    dbCtx.db.prepare('DELETE FROM invite_tokens WHERE expires_at <= ?').run(nowIso);

    const rows = dbCtx.db
      .prepare(
        'SELECT token_hash, label, created_at, expires_at FROM invite_tokens ORDER BY created_at DESC',
      )
      .all() as Array<{
      token_hash: string;
      label: string;
      created_at: string;
      expires_at: string;
    }>;

    sendOk(
      res,
      rows.map((r) => ({
        id: r.token_hash.slice(0, 16),
        label: r.label,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
      })),
    );
  });

  router.post('/invites', guard.requireAdmin, (req, res) => {
    try {
      const body = CreateInviteSchema.parse(req.body ?? {});
      const rawToken = `inv_${crypto.randomBytes(24).toString('hex')}`;
      const tokenHash = sha256NodeHex(rawToken);
      const now = new Date();
      const createdAt = now.toISOString();
      const expiresAt = new Date(now.getTime() + body.ttlHours * 3600 * 1000).toISOString();

      dbCtx.db
        .prepare(
          'INSERT INTO invite_tokens (token_hash, label, created_at, expires_at) VALUES (?, ?, ?, ?)',
        )
        .run(tokenHash, body.label, createdAt, expiresAt);

      dbCtx.logAudit({
        actorType: 'system',
        actorLabel: 'superlobster',
        action: 'ADMIN_INVITE_CREATED',
        targetId: tokenHash.slice(0, 16),
        ipAddress: req.ip,
        detail: { ttlHours: body.ttlHours, hasLabel: Boolean(body.label) },
      });

      sendOk(
        res,
        {
          id: tokenHash.slice(0, 16),
          inviteToken: rawToken,
          label: body.label,
          createdAt,
          expiresAt,
        },
        201,
      );
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/invites/:id', guard.requireAdmin, (req, res) => {
    const idPrefix = String(req.params.id).trim();
    if (!/^[0-9a-f]{8,64}$/i.test(idPrefix)) {
      sendErr(res, 400, 'INVALID_INVITE_ID', 'Invalid invite prefix');
      return;
    }

    const result = dbCtx.db
      .prepare('DELETE FROM invite_tokens WHERE token_hash LIKE ?')
      .run(`${idPrefix}%`);

    if (result.changes === 0) {
      sendErr(res, 404, 'NOT_FOUND', 'Pending invite not found');
      return;
    }

    dbCtx.logAudit({
      actorType: 'system',
      actorLabel: 'superlobster',
      action: 'ADMIN_INVITE_REVOKED',
      targetId: idPrefix,
      ipAddress: req.ip,
    });

    sendOk(res, { revoked: true, id: idPrefix });
  });

  void config;
  return router;
}
