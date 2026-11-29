/**
 * Authentication, Permission & Per-LobsterKey Rate-Limit Middleware
 *
 * Enforces:
 * - Hashed `api-` bearer token lookup (`SHA-256` at rest)
 * - Immediate revocation & expiry checks on `lb-` LobsterKey sessions
 * - Per-LobsterKey sliding-window rate limiting after authentication
 * - `requireHuman` gate on key management, blob bytes, sharing, and permanent purge
 * - `requirePermission` gate (`canRead`, `canWrite`, `canEdit`, `canDelete`)
 */

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DatabaseContext } from '../database/connection.js';
import { sendErr } from '../utils/httpEnvelope.js';
import { API_TOKEN_RE } from '../../lib/crypto/keyGen.js';

export type PermissionFlag = 'canRead' | 'canWrite' | 'canEdit' | 'canDelete';

export interface AuthPrincipal {
  ownerUuid: string;
  username: string;
  actorType: 'human' | 'agent';
  actorLabel: string;
  tokenHash: string;
  lobsterKeyId: string | null;
  permissions: Record<PermissionFlag, boolean>;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthPrincipal;
    }
  }
}

export function sha256NodeHex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function constantTimeHexEqual(hexA: string, hexB: string): boolean {
  if (hexA.length !== 64 || hexB.length !== 64) return false;
  try {
    const bufA = Buffer.from(hexA, 'hex');
    const bufB = Buffer.from(hexB, 'hex');
    if (bufA.byteLength !== 32 || bufB.byteLength !== 32) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

interface KeyWindowBucket {
  windowStartMs: number;
  count: number;
}

export function createAuthMiddleware(dbCtx: DatabaseContext) {
  const keyBuckets = new Map<string, KeyWindowBucket>();

  const lookupSessionStmt = dbCtx.db.prepare(`
    SELECT
      t.token_hash,
      t.owner_uuid,
      t.actor_type,
      t.lobster_key_id,
      t.expires_at,
      u.username,
      lk.name AS lk_name,
      lk.can_read,
      lk.can_write,
      lk.can_edit,
      lk.can_delete,
      lk.rate_limit_per_min,
      lk.expires_at AS lk_expires_at,
      lk.revoked_at AS lk_revoked_at
    FROM api_tokens t
    JOIN users u ON u.uuid = t.owner_uuid
    LEFT JOIN lobster_keys lk ON lk.id = t.lobster_key_id
    WHERE t.token_hash = ?
  `);

  const touchLobsterKeyStmt = dbCtx.db.prepare(`
    UPDATE lobster_keys SET last_used_at = ? WHERE id = ?
  `);

  const deleteTokenStmt = dbCtx.db.prepare(`
    DELETE FROM api_tokens WHERE token_hash = ?
  `);

  function requireAuth(req: Request, res: Response, next: NextFunction): void {
    const header = req.headers.authorization ?? '';
    if (!header.startsWith('Bearer ')) {
      sendErr(res, 401, 'UNAUTHORIZED', 'Missing Bearer session token');
      return;
    }
    const rawToken = header.slice('Bearer '.length).trim();
    if (!API_TOKEN_RE.test(rawToken)) {
      sendErr(res, 401, 'INVALID_TOKEN', 'Malformed api- session token');
      return;
    }

    const tokenHash = sha256NodeHex(rawToken);
    const row = lookupSessionStmt.get(tokenHash) as Record<string, unknown> | undefined;
    if (!row) {
      sendErr(res, 401, 'UNAUTHORIZED', 'Invalid or expired session token');
      return;
    }

    const nowIso = new Date().toISOString();
    if (typeof row.expires_at === 'string' && row.expires_at <= nowIso) {
      deleteTokenStmt.run(tokenHash);
      sendErr(res, 401, 'TOKEN_EXPIRED', 'Session token has expired');
      return;
    }

    if (row.actor_type === 'agent') {
      if (!row.lobster_key_id || row.lk_revoked_at) {
        deleteTokenStmt.run(tokenHash);
        sendErr(res, 401, 'KEY_REVOKED', 'LobsterKey has been revoked');
        return;
      }
      if (typeof row.lk_expires_at === 'string' && row.lk_expires_at <= nowIso) {
        deleteTokenStmt.run(tokenHash);
        sendErr(res, 401, 'KEY_EXPIRED', 'LobsterKey has expired');
        return;
      }

      // Per-LobsterKey rate limiting (1-minute window)
      const lkId = String(row.lobster_key_id);
      const limit = Number(row.rate_limit_per_min ?? 120);
      const nowMs = Date.now();
      const bucket = keyBuckets.get(lkId);
      if (!bucket || nowMs - bucket.windowStartMs >= 60_000) {
        keyBuckets.set(lkId, { windowStartMs: nowMs, count: 1 });
      } else {
        bucket.count += 1;
        if (bucket.count > limit) {
          sendErr(res, 429, 'RATE_LIMITED', `LobsterKey rate limit exceeded (${limit}/min)`);
          return;
        }
      }
      touchLobsterKeyStmt.run(nowIso, lkId);

      req.auth = {
        ownerUuid: String(row.owner_uuid),
        username: String(row.username),
        actorType: 'agent',
        actorLabel: `agent:${String(row.lk_name ?? 'lobster')}`,
        tokenHash,
        lobsterKeyId: lkId,
        permissions: {
          canRead: Boolean(row.can_read),
          canWrite: Boolean(row.can_write),
          canEdit: Boolean(row.can_edit),
          canDelete: Boolean(row.can_delete),
        },
      };
      next();
      return;
    }

    req.auth = {
      ownerUuid: String(row.owner_uuid),
      username: String(row.username),
      actorType: 'human',
      actorLabel: `human:${String(row.username)}`,
      tokenHash,
      lobsterKeyId: null,
      permissions: {
        canRead: true,
        canWrite: true,
        canEdit: true,
        canDelete: true,
      },
    };
    next();
  }

  function requireHuman(req: Request, res: Response, next: NextFunction): void {
    if (!req.auth) {
      sendErr(res, 401, 'UNAUTHORIZED', 'Authentication required');
      return;
    }
    if (req.auth.actorType !== 'human') {
      sendErr(res, 403, 'HUMAN_ONLY', 'This endpoint requires a human ClawKey session');
      return;
    }
    next();
  }

  function requirePermission(flag: PermissionFlag) {
    return (req: Request, res: Response, next: NextFunction): void => {
      if (!req.auth) {
        sendErr(res, 401, 'UNAUTHORIZED', 'Authentication required');
        return;
      }
      if (!req.auth.permissions[flag]) {
        sendErr(res, 403, 'FORBIDDEN', `Missing required permission: ${flag}`);
        return;
      }
      next();
    };
  }

  return { requireAuth, requireHuman, requirePermission };
}
