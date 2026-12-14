/**
 * Human-Sovereign Authentication Middleware (`auth.ts`)
 *
 * Enforces:
 * - Hashed `api-` bearer token lookup (`SHA-256` at rest)
 * - 1:1 mapping to an authenticated `hu-` human vault owner (`users.uuid`)
 */

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DatabaseContext } from '../database/connection.js';
import { sendErr } from '../utils/httpEnvelope.js';
import { API_TOKEN_RE } from '../../lib/crypto/keyGen.js';

export interface AuthPrincipal {
  ownerUuid: string;
  username: string;
  actorLabel: string;
  tokenHash: string;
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

export function createAuthMiddleware(dbCtx: DatabaseContext) {
  const lookupSessionStmt = dbCtx.db.prepare(`
    SELECT
      t.token_hash,
      t.owner_uuid,
      t.expires_at,
      u.username
    FROM api_tokens t
    JOIN users u ON u.uuid = t.owner_uuid
    WHERE t.token_hash = ?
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

    req.auth = {
      ownerUuid: String(row.owner_uuid),
      username: String(row.username),
      actorLabel: `human:${String(row.username)}`,
      tokenHash,
    };
    next();
  }

  return { requireAuth };
}
