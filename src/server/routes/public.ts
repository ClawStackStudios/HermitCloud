/**
 * Public Gateway Metadata & Unified Signup Gate Evaluator (`/api/public/*`)
 */

import { Router } from 'express';
import type { RuntimeConfig } from '../config/storageConfig.js';
import type { DatabaseContext } from '../database/connection.js';
import { sha256NodeHex } from '../middleware/auth.js';
import { readSystemSettingBool } from '../utils/backupManager.js';
import { sendOk } from '../utils/httpEnvelope.js';

export type SignupGateReason =
  | 'first_user_genesis'
  | 'invite_valid'
  | 'open'
  | 'env_disabled'
  | 'admin_disabled';

export interface SignupGateStatus {
  initialized: boolean;
  signupsAllowed: boolean;
  registrationOpen: boolean;
  disableSignupsEnforced: boolean;
  reason: SignupGateReason;
  inviteValid: boolean;
  inviteLabel?: string;
}

export function evaluateSignupGate(
  config: RuntimeConfig,
  dbCtx: DatabaseContext,
  rawInviteToken?: string,
): SignupGateStatus {
  const nowIso = new Date().toISOString();
  dbCtx.db.prepare('DELETE FROM invite_tokens WHERE expires_at <= ?').run(nowIso);

  const { count } = dbCtx.db.prepare('SELECT COUNT(*) AS count FROM users').get() as {
    count: number;
  };
  const initialized = count > 0;

  let inviteValid = false;
  let inviteLabel: string | undefined;
  const trimmedInvite = (rawInviteToken ?? '').trim();
  if (trimmedInvite) {
    const tokenHash = sha256NodeHex(trimmedInvite);
    const invite = dbCtx.db
      .prepare('SELECT label FROM invite_tokens WHERE token_hash = ? AND expires_at > ?')
      .get(tokenHash, nowIso) as { label: string } | undefined;
    if (invite) {
      inviteValid = true;
      inviteLabel = invite.label || undefined;
    }
  }

  if (!initialized) {
    return {
      initialized: false,
      signupsAllowed: true,
      registrationOpen: true,
      disableSignupsEnforced: config.disableSignups,
      reason: 'first_user_genesis',
      inviteValid,
      inviteLabel,
    };
  }

  if (inviteValid) {
    return {
      initialized: true,
      signupsAllowed: true,
      registrationOpen: true,
      disableSignupsEnforced: config.disableSignups,
      reason: 'invite_valid',
      inviteValid: true,
      inviteLabel,
    };
  }

  if (config.disableSignups) {
    return {
      initialized: true,
      signupsAllowed: false,
      registrationOpen: false,
      disableSignupsEnforced: true,
      reason: 'env_disabled',
      inviteValid: false,
    };
  }

  const adminAllowsSignups = readSystemSettingBool(dbCtx, 'allow_signups', true);
  if (!adminAllowsSignups) {
    return {
      initialized: true,
      signupsAllowed: false,
      registrationOpen: false,
      disableSignupsEnforced: false,
      reason: 'admin_disabled',
      inviteValid: false,
    };
  }

  return {
    initialized: true,
    signupsAllowed: true,
    registrationOpen: true,
    disableSignupsEnforced: false,
    reason: 'open',
    inviteValid: false,
  };
}

export function createPublicRouter(config: RuntimeConfig, dbCtx: DatabaseContext): Router {
  const router = Router();

  router.get('/signup-status', (req, res) => {
    const invite = typeof req.query.invite === 'string' ? req.query.invite : undefined;
    sendOk(res, evaluateSignupGate(config, dbCtx, invite));
  });

  return router;
}
