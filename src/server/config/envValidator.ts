/**
 * Runtime environment validators for the HermitCloud Carapace API & SuperLobster plane.
 */

const WEAK_ADMIN_TOKENS = new Set([
  'changeme',
  'admin',
  'password',
  'superlobster',
  'hermitcloud',
  '1234567890123456',
  'your_secure_token_here',
  'replace_with_openssl_rand_hex_24',
]);

export function isTruthyEnvFlag(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

export function isDisableSignupsEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  return isTruthyEnvFlag(env.DISABLE_SIGNUPS);
}

export function isValidAdminToken(token: string | undefined): token is string {
  if (typeof token !== 'string') return false;
  const trimmed = token.trim();
  if (trimmed.length < 16) return false;
  if (WEAK_ADMIN_TOKENS.has(trimmed.toLowerCase())) return false;
  if (/^(.)\1+$/.test(trimmed)) return false;
  return true;
}

export interface BootEnvDiagnostics {
  disableSignups: boolean;
  adminPanelEnabled: boolean;
  warnings: string[];
}

export function collectBootEnvDiagnostics(env: NodeJS.ProcessEnv = process.env): BootEnvDiagnostics {
  const warnings: string[] = [];
  const disableSignups = isDisableSignupsEnforced(env);
  const rawAdminToken = (env.ADMIN_TOKEN ?? '').trim();
  const adminPanelEnabled = isValidAdminToken(rawAdminToken);

  if (!rawAdminToken) {
    warnings.push(
      '[SuperLobster] ADMIN_TOKEN is not set — /superlobster control plane is sealed (HTTP 503).',
    );
  } else if (!adminPanelEnabled) {
    warnings.push(
      '[SuperLobster] ADMIN_TOKEN is too short (<16 chars) or uses a placeholder value — /superlobster remains sealed (HTTP 503).',
    );
  }

  return {
    disableSignups,
    adminPanelEnabled,
    warnings,
  };
}
