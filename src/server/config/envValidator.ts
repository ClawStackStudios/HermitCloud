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

export type TlsMinVersion = 'TLSv1.3' | 'TLSv1.2';

export function resolveTlsEnabled(env: NodeJS.ProcessEnv = process.env, nodeEnv?: string): boolean {
  const raw = (env.TLS_ENABLED ?? '').trim().toLowerCase();
  if (raw === 'true' || raw === '1' || raw === 'yes') return true;
  if (raw === 'false' || raw === '0' || raw === 'no') return false;
  const resolvedEnv = (nodeEnv ?? env.NODE_ENV ?? 'development').trim() || 'development';
  return resolvedEnv === 'production';
}

export function resolveTlsMinVersion(env: NodeJS.ProcessEnv = process.env): TlsMinVersion {
  const raw = (env.TLS_MIN_VERSION ?? '').trim();
  if (raw === 'TLSv1.2') return 'TLSv1.2';
  return 'TLSv1.3';
}

export interface BootEnvDiagnostics {
  disableSignups: boolean;
  adminPanelEnabled: boolean;
  tlsEnabled: boolean;
  tlsMinVersion: TlsMinVersion;
  warnings: string[];
}

export function collectBootEnvDiagnostics(env: NodeJS.ProcessEnv = process.env): BootEnvDiagnostics {
  const warnings: string[] = [];
  const disableSignups = isDisableSignupsEnforced(env);
  const rawAdminToken = (env.ADMIN_TOKEN ?? '').trim();
  const adminPanelEnabled = isValidAdminToken(rawAdminToken);
  const tlsEnabled = resolveTlsEnabled(env);
  const tlsMinVersion = resolveTlsMinVersion(env);
  const rawCert = (env.TLS_CERT_PATH ?? '').trim();
  const rawKey = (env.TLS_KEY_PATH ?? '').trim();

  if (!rawAdminToken) {
    warnings.push(
      '[SuperLobster] ADMIN_TOKEN is not set — /superlobster control plane is sealed (HTTP 503).',
    );
  } else if (!adminPanelEnabled) {
    warnings.push(
      '[SuperLobster] ADMIN_TOKEN is too short (<16 chars) or uses a placeholder value — /superlobster remains sealed (HTTP 503).',
    );
  }

  if (tlsEnabled && Boolean(rawCert) !== Boolean(rawKey)) {
    warnings.push('[TLS] TLS_CERT_PATH and TLS_KEY_PATH must both be set together.');
  }

  if (!tlsEnabled) {
    warnings.push(
      '[TLS] TLS_ENABLED is false — serving plain HTTP (expected for dev/test or behind Cloudflare Tunnel / reverse proxy).',
    );
  }

  return {
    disableSignups,
    adminPanelEnabled,
    tlsEnabled,
    tlsMinVersion,
    warnings,
  };
}
