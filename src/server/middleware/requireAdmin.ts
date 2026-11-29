/**
 * SuperLobster Admin Session Guard (Vaultwarden Pattern)
 *
 * Isolates control-plane access (`/api/admin/*`) from user `Bearer` auth:
 * - Requires a valid >=16-char `.env` ADMIN_TOKEN checked with SHA-256 + timingSafeEqual
 * - Issues a volatile in-memory session cookie (`hc_admin_session`) with 20-min sliding TTL
 * - Returns HTTP 503 when ADMIN_TOKEN is missing or weak
 */

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { RuntimeConfig } from '../config/storageConfig.js';
import { sendErr } from '../utils/httpEnvelope.js';

export const ADMIN_COOKIE_NAME = 'hc_admin_session';
export const ADMIN_SESSION_TTL_MS = 20 * 60 * 1000;

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

export function constantTimeTokenMatch(candidate: string, expected: string): boolean {
  const a = sha256Digest(candidate);
  const b = sha256Digest(expected);
  return crypto.timingSafeEqual(a, b);
}

export function parseCookieHeader(rawCookie: string | undefined): Record<string, string> {
  if (!rawCookie) return {};
  const result: Record<string, string> = {};
  for (const part of rawCookie.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function isRequestHttps(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0]?.trim().toLowerCase() === 'https';
  }
  return false;
}

export interface AdminSessionGuard {
  isEnabled: () => boolean;
  verifyToken: (candidate: string) => boolean;
  createSession: () => { sessionId: string; expiresAt: number };
  isSessionValid: (sessionId: string | undefined) => boolean;
  destroySession: (sessionId: string | undefined) => void;
  extractSessionId: (req: Request) => string | undefined;
  setSessionCookie: (req: Request, res: Response, sessionId: string) => void;
  clearSessionCookie: (req: Request, res: Response) => void;
  requireAdmin: (req: Request, res: Response, next: NextFunction) => void;
  dispose: () => void;
}

export function createAdminSessionGuard(config: RuntimeConfig): AdminSessionGuard {
  const sessions = new Map<string, { expiresAt: number }>();

  const sweepTimer = setInterval(() => {
    const now = Date.now();
    for (const [id, entry] of sessions.entries()) {
      if (entry.expiresAt <= now) {
        sessions.delete(id);
      }
    }
  }, 60_000);
  sweepTimer.unref();

  const isEnabled = (): boolean => config.adminTokenValid && Boolean(config.adminToken);

  const verifyToken = (candidate: string): boolean => {
    if (!isEnabled() || !config.adminToken) return false;
    return constantTimeTokenMatch(candidate.trim(), config.adminToken);
  };

  const createSession = () => {
    const sessionId = crypto.randomBytes(32).toString('hex');
    const expiresAt = Date.now() + ADMIN_SESSION_TTL_MS;
    sessions.set(sessionId, { expiresAt });
    return { sessionId, expiresAt };
  };

  const isSessionValid = (sessionId: string | undefined): boolean => {
    if (!sessionId) return false;
    const entry = sessions.get(sessionId);
    if (!entry) return false;
    if (entry.expiresAt <= Date.now()) {
      sessions.delete(sessionId);
      return false;
    }
    entry.expiresAt = Date.now() + ADMIN_SESSION_TTL_MS;
    return true;
  };

  const destroySession = (sessionId: string | undefined): void => {
    if (sessionId) {
      sessions.delete(sessionId);
    }
  };

  const extractSessionId = (req: Request): string | undefined => {
    const cookies = parseCookieHeader(req.headers.cookie);
    const cookieVal = cookies[ADMIN_COOKIE_NAME];
    return cookieVal && /^[0-9a-f]{64}$/.test(cookieVal) ? cookieVal : undefined;
  };

  const buildCookieAttributes = (req: Request, maxAgeSeconds: number): string => {
    const attrs = [
      'HttpOnly',
      'SameSite=Strict',
      'Path=/api/admin',
      `Max-Age=${maxAgeSeconds}`,
    ];
    if (isRequestHttps(req)) {
      attrs.push('Secure');
    }
    return attrs.join('; ');
  };

  const setSessionCookie = (req: Request, res: Response, sessionId: string): void => {
    const ttlSeconds = Math.floor(ADMIN_SESSION_TTL_MS / 1000);
    res.setHeader(
      'Set-Cookie',
      `${ADMIN_COOKIE_NAME}=${sessionId}; ${buildCookieAttributes(req, ttlSeconds)}`,
    );
  };

  const clearSessionCookie = (req: Request, res: Response): void => {
    res.setHeader('Set-Cookie', `${ADMIN_COOKIE_NAME}=; ${buildCookieAttributes(req, 0)}`);
  };

  const requireAdmin = (req: Request, res: Response, next: NextFunction): void => {
    if (!isEnabled()) {
      sendErr(
        res,
        503,
        'ADMIN_DISABLED',
        'SuperLobster control plane is sealed: configure a strong ADMIN_TOKEN (>= 16 chars) in .env.',
      );
      return;
    }

    const sessionId = extractSessionId(req);
    if (!isSessionValid(sessionId)) {
      sendErr(
        res,
        401,
        'ADMIN_UNAUTHORIZED',
        'SuperLobster session expired or missing. Authenticate with ADMIN_TOKEN.',
      );
      return;
    }

    setSessionCookie(req, res, sessionId!);
    next();
  };

  const dispose = (): void => {
    clearInterval(sweepTimer);
    sessions.clear();
  };

  return {
    isEnabled,
    verifyToken,
    createSession,
    isSessionValid,
    destroySession,
    extractSessionId,
    setSessionCookie,
    clearSessionCookie,
    requireAdmin,
    dispose,
  };
}
