/**
 * Identity & Session Routes (`/api/auth/*`)
 *
 * Registration Gate:
 * Genesis User #1 always hatches freely. Subsequent signups follow `DISABLE_SIGNUPS` (.env),
 * SuperLobster runtime `system_settings.allow_signups`, or single-use `inv_` invites.
 */

import { Router } from 'express';
import { z } from 'zod';
import { generateApiToken } from '../../lib/crypto/keyGen.js';
import type { RuntimeConfig } from '../config/storageConfig.js';
import type { DatabaseContext } from '../database/connection.js';
import { constantTimeHexEqual, sha256NodeHex } from '../middleware/auth.js';
import { readSystemSettingInt } from '../utils/backupManager.js';
import type { FieldCipher } from '../utils/fieldEncryption.js';
import { handleRouteError, sendErr, sendOk } from '../utils/httpEnvelope.js';
import { prepareRead, prepareWrite } from '../utils/metadataGuard.js';
import { evaluateSignupGate } from './public.js';

const AVATAR_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_BYTES = 256 * 1024;
const GIB = 1024 * 1024 * 1024;

const RegisterSchema = z.object({
  uuid: z.string().uuid(),
  username: z
    .string()
    .trim()
    .min(2)
    .max(48)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Username may only contain letters, numbers, underscores, and hyphens'),
  keyHash: z.string().regex(/^[0-9a-f]{64}$/, 'keyHash must be a lowercase 64-char SHA-256 hex digest'),
  displayName: z.string().trim().max(80).optional(),
  inviteToken: z.string().trim().max(128).optional(),
});

const TokenExchangeSchema = z.object({
  keyHash: z.string().regex(/^[0-9a-f]{64}$/, 'keyHash must be a lowercase 64-char SHA-256 hex digest'),
});

const ProfileUpdateSchema = z.object({
  displayName: z.string().trim().max(80).optional(),
  avatarData: z
    .string()
    .max(360_000)
    .refine((v) => v === '' || AVATAR_DATA_URL_RE.test(v), 'Avatar must be a PNG, JPEG, or WebP data URL')
    .refine((v) => {
      if (v === '') return true;
      const b64 = v.slice(v.indexOf(',') + 1);
      return Buffer.from(b64, 'base64').byteLength <= MAX_AVATAR_BYTES;
    }, 'Avatar image exceeds 256 KB maximum size')
    .optional(),
  trashRetentionDays: z.union([z.literal(30), z.literal(60), z.literal(90)]).optional(),
});

function resolveNewUserQuotaBytes(config: RuntimeConfig, dbCtx: DatabaseContext): number {
  if (config.nodeEnv === 'test' && config.libraryQuotaBytes < GIB) {
    return config.libraryQuotaBytes;
  }
  const quotaGb = readSystemSettingInt(dbCtx, 'default_user_quota_gb', 50, 1, 10240);
  return quotaGb * GIB;
}

export function createAuthRouter(
  config: RuntimeConfig,
  dbCtx: DatabaseContext,
  authMw: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>,
  fieldCipher: FieldCipher | null = null,
): Router {
  const router = Router();
  const { requireAuth, requireHuman } = authMw;

  const insertUserStmt = dbCtx.db.prepare(`
    INSERT INTO users (uuid, username, key_hash, quota_bytes, display_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const allUsersStmt = dbCtx.db.prepare('SELECT uuid, username, key_hash, quota_bytes, created_at FROM users');
  const allAgentKeysStmt = dbCtx.db.prepare(`
    SELECT lk.*, u.username AS owner_username
    FROM lobster_keys lk
    JOIN users u ON u.uuid = lk.owner_uuid
    WHERE lk.revoked_at IS NULL
  `);
  const insertTokenStmt = dbCtx.db.prepare(`
    INSERT INTO api_tokens (token_hash, owner_uuid, actor_type, lobster_key_id, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const deleteTokenStmt = dbCtx.db.prepare('DELETE FROM api_tokens WHERE token_hash = ?');
  const purgeExpiredTokensStmt = dbCtx.db.prepare('DELETE FROM api_tokens WHERE expires_at <= ?');

  router.get('/status', (req, res) => {
    const invite = typeof req.query.invite === 'string' ? req.query.invite : undefined;
    sendOk(res, evaluateSignupGate(config, dbCtx, invite));
  });

  router.post('/register', (req, res) => {
    try {
      const body = RegisterSchema.parse(req.body);
      const sealedDisplayName = body.displayName
        ? (prepareWrite('users', { display_name: body.displayName }, fieldCipher).display_name as string)
        : '';

      const registerTx = dbCtx.db.transaction(() => {
        const gate = evaluateSignupGate(config, dbCtx, body.inviteToken);
        if (gate.initialized && !gate.signupsAllowed) {
          return { gated: true as const, reason: gate.reason };
        }
        if (body.inviteToken?.trim() && gate.initialized && !gate.inviteValid) {
          return { invalidInvite: true as const };
        }

        const existingByName = dbCtx.db
          .prepare('SELECT 1 FROM users WHERE lower(username) = lower(?)')
          .get(body.username);
        if (existingByName) {
          return { conflict: 'Username already registered' as const };
        }
        const existingByUuid = dbCtx.db.prepare('SELECT 1 FROM users WHERE uuid = ?').get(body.uuid);
        if (existingByUuid) {
          return { conflict: 'Identity UUID already registered' as const };
        }

        let usedInvite = false;
        if (gate.initialized && body.inviteToken?.trim()) {
          const inviteHash = sha256NodeHex(body.inviteToken.trim());
          const burned = dbCtx.db
            .prepare('DELETE FROM invite_tokens WHERE token_hash = ? AND expires_at > ?')
            .run(inviteHash, new Date().toISOString());
          if (burned.changes === 0) {
            return { invalidInvite: true as const };
          }
          usedInvite = true;
        }

        const quotaBytes = resolveNewUserQuotaBytes(config, dbCtx);
        const createdAt = new Date().toISOString();
        insertUserStmt.run(
          body.uuid,
          body.username,
          body.keyHash,
          quotaBytes,
          sealedDisplayName,
          createdAt,
        );
        return { gated: false as const, createdAt, quotaBytes, usedInvite };
      });

      const outcome = registerTx();
      if ('gated' in outcome && outcome.gated) {
        dbCtx.logAudit({
          actorType: 'public',
          action: 'AUTH_REGISTER_BLOCKED_GATE',
          ipAddress: req.ip,
          detail: { reason: outcome.reason },
        });
        sendErr(
          res,
          403,
          'REGISTRATION_LOCKED',
          outcome.reason === 'env_disabled'
            ? 'Public signups are disabled by server policy (DISABLE_SIGNUPS=true). Request a single-use invite link from your operator.'
            : 'Public signups are currently closed. Request a single-use invite link or reopen hatchbacks in SuperLobster.',
        );
        return;
      }
      if ('invalidInvite' in outcome && outcome.invalidInvite) {
        dbCtx.logAudit({
          actorType: 'public',
          action: 'AUTH_REGISTER_INVALID_INVITE',
          ipAddress: req.ip,
        });
        sendErr(
          res,
          403,
          'INVALID_INVITE',
          'This single-use invite token is invalid, expired, or has already been redeemed.',
        );
        return;
      }
      if ('conflict' in outcome && outcome.conflict) {
        sendErr(res, 409, 'IDENTITY_EXISTS', outcome.conflict);
        return;
      }

      dbCtx.logAudit({
        ownerUuid: body.uuid,
        actorType: 'human',
        actorLabel: `human:${body.username}`,
        action: 'AUTH_IDENTITY_HATCHED',
        targetId: body.uuid,
        ipAddress: req.ip,
        detail: { usedInvite: outcome.usedInvite },
      });

      sendOk(
        res,
        {
          uuid: body.uuid,
          username: body.username,
          quotaBytes: outcome.quotaBytes,
          createdAt: outcome.createdAt,
        },
        201,
      );
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/token', (req, res) => {
    try {
      const { keyHash } = TokenExchangeSchema.parse(req.body);
      const now = new Date();
      const nowIso = now.toISOString();
      purgeExpiredTokensStmt.run(nowIso);

      // Constant-time scan across human owners first
      const users = allUsersStmt.all() as Array<{
        uuid: string;
        username: string;
        key_hash: string;
        quota_bytes: number;
      }>;
      const matchedHuman = users.find((u) => constantTimeHexEqual(u.key_hash, keyHash));

      if (matchedHuman) {
        const rawToken = generateApiToken();
        const tokenHash = sha256NodeHex(rawToken);
        const expiresAt = new Date(now.getTime() + config.tokenTtlMs).toISOString();
        insertTokenStmt.run(tokenHash, matchedHuman.uuid, 'human', null, nowIso, expiresAt);

        dbCtx.logAudit({
          ownerUuid: matchedHuman.uuid,
          actorType: 'human',
          actorLabel: `human:${matchedHuman.username}`,
          action: 'AUTH_SESSION_ISSUED',
          ipAddress: req.ip,
        });

        sendOk(res, {
          token: rawToken,
          expiresAt,
          actorType: 'human' as const,
          user: {
            uuid: matchedHuman.uuid,
            username: matchedHuman.username,
            quotaBytes: matchedHuman.quota_bytes,
          },
          permissions: {
            canRead: true,
            canWrite: true,
            canEdit: true,
            canDelete: true,
          },
        });
        return;
      }

      // Constant-time scan across active LobsterKeys
      const agentKeys = allAgentKeysStmt.all() as Array<Record<string, unknown>>;
      const matchedAgent = agentKeys.find((lk) => constantTimeHexEqual(String(lk.key_hash), keyHash));

      if (matchedAgent) {
        if (typeof matchedAgent.expires_at === 'string' && matchedAgent.expires_at <= nowIso) {
          sendErr(res, 401, 'KEY_EXPIRED', 'LobsterKey has expired');
          return;
        }
        const rawToken = generateApiToken();
        const tokenHash = sha256NodeHex(rawToken);
        const expiresAt = new Date(now.getTime() + config.tokenTtlMs).toISOString();
        const ownerUuid = String(matchedAgent.owner_uuid);
        const lkId = String(matchedAgent.id);

        insertTokenStmt.run(tokenHash, ownerUuid, 'agent', lkId, nowIso, expiresAt);
        dbCtx.logAudit({
          ownerUuid,
          actorType: 'agent',
          actorLabel: `agent:${String(matchedAgent.name)}`,
          action: 'AUTH_AGENT_SESSION_ISSUED',
          targetId: lkId,
          ipAddress: req.ip,
        });

        sendOk(res, {
          token: rawToken,
          expiresAt,
          actorType: 'agent' as const,
          agentName: String(matchedAgent.name),
          user: {
            uuid: ownerUuid,
            username: String(matchedAgent.owner_username),
          },
          permissions: {
            canRead: Boolean(matchedAgent.can_read),
            canWrite: Boolean(matchedAgent.can_write),
            canEdit: Boolean(matchedAgent.can_edit),
            canDelete: Boolean(matchedAgent.can_delete),
          },
        });
        return;
      }

      dbCtx.logAudit({
        actorType: 'public',
        action: 'AUTH_TOKEN_FAILED',
        ipAddress: req.ip,
      });
      sendErr(res, 401, 'INVALID_CREDENTIALS', 'Unrecognized ClawKey or LobsterKey hash');
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    const auth = req.auth!;
    const usageRow = dbCtx.db
      .prepare('SELECT COALESCE(SUM(size_bytes), 0) AS usedBytes FROM assets WHERE owner_uuid = ?')
      .get(auth.ownerUuid) as { usedBytes: number };
    const rawUserRow = dbCtx.db
      .prepare('SELECT quota_bytes, created_at, display_name, avatar_data, trash_retention_days FROM users WHERE uuid = ?')
      .get(auth.ownerUuid) as
      | {
          quota_bytes: number;
          created_at: string;
          display_name: string;
          avatar_data: string;
          trash_retention_days: number;
        }
      | undefined;
    const userRow = rawUserRow ? prepareRead('users', rawUserRow, fieldCipher) : undefined;

    sendOk(res, {
      uuid: auth.ownerUuid,
      username: auth.username,
      displayName: userRow?.display_name ?? '',
      avatarData: userRow?.avatar_data ?? '',
      trashRetentionDays: userRow?.trash_retention_days ?? 30,
      actorType: auth.actorType,
      actorLabel: auth.actorLabel,
      permissions: auth.permissions,
      usedBytes: usageRow.usedBytes,
      quotaBytes: userRow?.quota_bytes ?? config.libraryQuotaBytes,
      createdAt: userRow?.created_at,
    });
  });

  router.patch('/profile', requireAuth, requireHuman, (req, res) => {
    try {
      const auth = req.auth!;
      const body = ProfileUpdateSchema.parse(req.body);

      const rawExisting = dbCtx.db
        .prepare('SELECT display_name, avatar_data, trash_retention_days FROM users WHERE uuid = ?')
        .get(auth.ownerUuid) as
        | { display_name: string; avatar_data: string; trash_retention_days: number }
        | undefined;

      if (!rawExisting) {
        sendErr(res, 404, 'NOT_FOUND', 'Owner profile not found');
        return;
      }

      const existing = prepareRead('users', rawExisting, fieldCipher);
      const nextDisplayName = body.displayName !== undefined ? body.displayName : existing.display_name;
      const nextAvatarData = body.avatarData !== undefined ? body.avatarData : existing.avatar_data;
      const nextTrashRetentionDays =
        body.trashRetentionDays !== undefined ? body.trashRetentionDays : existing.trash_retention_days ?? 30;

      const sealed = prepareWrite(
        'users',
        { display_name: nextDisplayName, avatar_data: nextAvatarData },
        fieldCipher,
      );

      dbCtx.db
        .prepare('UPDATE users SET display_name = ?, avatar_data = ?, trash_retention_days = ? WHERE uuid = ?')
        .run(sealed.display_name, sealed.avatar_data, nextTrashRetentionDays, auth.ownerUuid);

      dbCtx.logAudit({
        ownerUuid: auth.ownerUuid,
        actorType: 'human',
        actorLabel: auth.actorLabel,
        action: 'AUTH_PROFILE_UPDATED',
        targetId: auth.ownerUuid,
        ipAddress: req.ip,
        detail: { trashRetentionDays: nextTrashRetentionDays },
      });

      sendOk(res, {
        uuid: auth.ownerUuid,
        username: auth.username,
        displayName: nextDisplayName,
        avatarData: nextAvatarData,
        trashRetentionDays: nextTrashRetentionDays,
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/logout', requireAuth, (req, res) => {
    const auth = req.auth!;
    deleteTokenStmt.run(auth.tokenHash);
    dbCtx.logAudit({
      ownerUuid: auth.ownerUuid,
      actorType: auth.actorType,
      actorLabel: auth.actorLabel,
      action: 'AUTH_SESSION_LOGOUT',
      ipAddress: req.ip,
    });
    sendOk(res, { loggedOut: true });
  });

  return router;
}
