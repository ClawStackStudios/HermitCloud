/**
 * Scoped LobsterKey (`lb-`) Management Routes (`/api/agent-keys`)
 *
 * Strictly gated by `requireHuman`. Plaintext `lb-` keys are returned ONCE at
 * mint time; the database stores only SHA-256 `key_hash` and a 12-char fingerprint.
 */

import { Router } from 'express';
import { z } from 'zod';
import { generateLobsterKey, generateUuid } from '../../lib/crypto/keyGen.js';
import type { DatabaseContext } from '../database/connection.js';
import { type createAuthMiddleware, sha256NodeHex } from '../middleware/auth.js';
import { handleRouteError, sendErr, sendOk } from '../utils/httpEnvelope.js';

const MintKeySchema = z.object({
  name: z.string().trim().min(1).max(64),
  permissions: z.object({
    canRead: z.boolean().default(true),
    canWrite: z.boolean().default(false),
    canEdit: z.boolean().default(false),
    canDelete: z.boolean().default(false),
  }),
  rateLimitPerMin: z.number().int().min(10).max(6000).default(120),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
});

export function createAgentKeysRouter(
  dbCtx: DatabaseContext,
  authMw: ReturnType<typeof createAuthMiddleware>,
): Router {
  const router = Router();
  router.use(authMw.requireAuth, authMw.requireHuman);

  router.get('/', (req, res) => {
    const ownerUuid = req.auth!.ownerUuid;
    const rows = dbCtx.db
      .prepare(`
        SELECT id, name, key_fingerprint, can_read, can_write, can_edit, can_delete,
               rate_limit_per_min, last_used_at, expires_at, revoked_at, created_at
        FROM lobster_keys
        WHERE owner_uuid = ?
        ORDER BY created_at DESC
      `)
      .all(ownerUuid) as Array<Record<string, unknown>>;

    sendOk(
      res,
      rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        keyFingerprint: String(r.key_fingerprint),
        permissions: {
          canRead: Boolean(r.can_read),
          canWrite: Boolean(r.can_write),
          canEdit: Boolean(r.can_edit),
          canDelete: Boolean(r.can_delete),
        },
        rateLimitPerMin: Number(r.rate_limit_per_min),
        lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
        expiresAt: r.expires_at ? String(r.expires_at) : null,
        revokedAt: r.revoked_at ? String(r.revoked_at) : null,
        createdAt: String(r.created_at),
      })),
    );
  });

  router.post('/', (req, res) => {
    try {
      const ownerUuid = req.auth!.ownerUuid;
      const body = MintKeySchema.parse(req.body);

      const id = generateUuid();
      const rawKey = generateLobsterKey();
      const keyHash = sha256NodeHex(rawKey);
      const fingerprint = `${rawKey.slice(0, 11)}…`;
      const now = new Date();
      const createdAt = now.toISOString();
      const expiresAt = body.expiresInDays
        ? new Date(now.getTime() + body.expiresInDays * 86_400_000).toISOString()
        : null;

      dbCtx.db
        .prepare(`
          INSERT INTO lobster_keys (
            id, owner_uuid, name, key_hash, key_fingerprint,
            can_read, can_write, can_edit, can_delete,
            rate_limit_per_min, expires_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          id,
          ownerUuid,
          body.name,
          keyHash,
          fingerprint,
          body.permissions.canRead ? 1 : 0,
          body.permissions.canWrite ? 1 : 0,
          body.permissions.canEdit ? 1 : 0,
          body.permissions.canDelete ? 1 : 0,
          body.rateLimitPerMin,
          expiresAt,
          createdAt,
        );

      dbCtx.logAudit({
        ownerUuid,
        actorType: 'human',
        actorLabel: req.auth!.actorLabel,
        action: 'LOBSTER_KEY_MINTED',
        targetId: id,
        ipAddress: req.ip,
      });

      sendOk(
        res,
        {
          id,
          name: body.name,
          plaintextKey: rawKey,
          keyFingerprint: fingerprint,
          permissions: body.permissions,
          rateLimitPerMin: body.rateLimitPerMin,
          expiresAt,
          createdAt,
        },
        201,
      );
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.patch('/:id/revoke', (req, res) => {
    const ownerUuid = req.auth!.ownerUuid;
    const keyId = req.params.id;
    const nowIso = new Date().toISOString();

    const result = dbCtx.db
      .prepare('UPDATE lobster_keys SET revoked_at = ? WHERE id = ? AND owner_uuid = ? AND revoked_at IS NULL')
      .run(nowIso, keyId, ownerUuid);

    if (result.changes === 0) {
      sendErr(res, 404, 'NOT_FOUND', 'Active LobsterKey not found');
      return;
    }

    dbCtx.db.prepare('DELETE FROM api_tokens WHERE lobster_key_id = ?').run(keyId);
    dbCtx.logAudit({
      ownerUuid,
      actorType: 'human',
      actorLabel: req.auth!.actorLabel,
      action: 'LOBSTER_KEY_REVOKED',
      targetId: keyId,
      ipAddress: req.ip,
    });

    sendOk(res, { id: keyId, revokedAt: nowIso });
  });

  router.delete('/:id', (req, res) => {
    const ownerUuid = req.auth!.ownerUuid;
    const keyId = req.params.id;
    const result = dbCtx.db
      .prepare('DELETE FROM lobster_keys WHERE id = ? AND owner_uuid = ?')
      .run(keyId, ownerUuid);

    if (result.changes === 0) {
      sendErr(res, 404, 'NOT_FOUND', 'LobsterKey not found');
      return;
    }

    dbCtx.logAudit({
      ownerUuid,
      actorType: 'human',
      actorLabel: req.auth!.actorLabel,
      action: 'LOBSTER_KEY_DELETED',
      targetId: keyId,
      ipAddress: req.ip,
    });

    sendOk(res, { deleted: true });
  });

  return router;
}
