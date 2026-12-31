/**
 * HermitCloud Runtime & Storage Ceiling Configuration
 *
 * Clamps user-configurable environment variables into safe integer ranges
 * and validates cryptographic entropy at startup.
 */

import path from 'node:path';
import {
  type TlsMinVersion,
  isDisableSignupsEnforced,
  isValidAdminToken,
  resolveTlsEnabled,
  resolveTlsMinVersion,
} from './envValidator.js';

export interface RuntimeConfig {
  nodeEnv: string;
  port: number;
  dataDir: string;
  maxAssetBytes: number;
  libraryQuotaBytes: number;
  maxChunkBytes: number;
  disableSignups: boolean;
  adminToken?: string;
  adminTokenValid: boolean;
  tokenTtlMs: number;
  trustProxy: boolean;
  corsOrigin: string;
  dbEncryptionKey?: string;
  tlsEnabled: boolean;
  tlsMinVersion: TlsMinVersion;
  tlsCertPath?: string;
  tlsKeyPath?: string;
}

const MIB = 1024 * 1024;

export function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function resolveDataDir(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return path.resolve(process.cwd(), 'data');
  }
  return path.resolve(trimmed);
}

export function loadRuntimeConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const nodeEnv = (env.NODE_ENV ?? 'development').trim() || 'development';
  const defaultPort = nodeEnv === 'production' ? 6767 : 6868;
  const port = clampInt(env.PORT, defaultPort, 1, 65535);
  const dataDir = resolveDataDir(env.DATA_DIR);

  const maxAssetMb = clampInt(env.MAX_ASSET_MB, 5120, 1, 20_480); // 1 MB .. 20 GB
  const libraryQuotaMb = clampInt(env.LIBRARY_QUOTA_MB, 204_800, 10, 10_485_760); // 10 MB .. 10 TB
  const tokenTtlMinutes = clampInt(env.TOKEN_TTL_MINUTES, 1440, 5, 525_600);

  const rawDbKey = (env.DB_ENCRYPTION_KEY ?? '').trim();
  if (rawDbKey) {
    const normalized = rawDbKey.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = Buffer.from(normalized, 'base64');
    if (decoded.byteLength < 32) {
      throw new Error(
        `[HermitCloud] DB_ENCRYPTION_KEY decoded to ${decoded.byteLength} bytes; at least 32 bytes (256 bits) required.`,
      );
    }
  }

  const rawAdminToken = (env.ADMIN_TOKEN ?? '').trim();
  const adminTokenValid = isValidAdminToken(rawAdminToken);
  const tlsEnabled = resolveTlsEnabled(env, nodeEnv);
  const tlsMinVersion = resolveTlsMinVersion(env);
  const tlsCertPath = (env.TLS_CERT_PATH ?? '').trim() || undefined;
  const tlsKeyPath = (env.TLS_KEY_PATH ?? '').trim() || undefined;

  return {
    nodeEnv,
    port,
    dataDir,
    maxAssetBytes: maxAssetMb * MIB,
    libraryQuotaBytes: libraryQuotaMb * MIB,
    // 4 MiB plaintext chunk + header/tag allowance
    maxChunkBytes: 4 * MIB + 4096,
    disableSignups: isDisableSignupsEnforced(env),
    adminToken: adminTokenValid ? rawAdminToken : undefined,
    adminTokenValid,
    tokenTtlMs: tokenTtlMinutes * 60 * 1000,
    trustProxy: (env.TRUST_PROXY ?? '').trim().toLowerCase() === 'true',
    corsOrigin: (env.CORS_ORIGIN ?? '').trim(),
    dbEncryptionKey: rawDbKey || undefined,
    tlsEnabled,
    tlsMinVersion,
    tlsCertPath,
    tlsKeyPath,
  };
}
