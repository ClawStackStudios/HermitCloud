/**
 * Self-Signed TLS 1.3 Certificate Manager (`tlsManager.ts`)
 *
 * Transposed from ShellGuard's `tlsManager.ts` pattern:
 * - Generates a stable 10-year EC P-256 self-signed certificate on first boot
 *   and persists it under `DATA_DIR/certs/{cert,key}.pem` (`0o700` dir, `0o600` files)
 *   so browsers and Android keep a single TOFU trust exception across restarts.
 * - Supports BYO certificates via `TLS_CERT_PATH` + `TLS_KEY_PATH` (both required).
 * - Supports hot-reloading the live `https.Server` context via `registerTlsReloadListener`.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import selfsigned from 'selfsigned';
import type { RuntimeConfig } from '../config/storageConfig.js';

export type TlsMode = 'BYO_CERT' | 'SELF_SIGNED' | 'DISABLED';

export interface TlsMaterials {
  key: string;
  cert: string;
  certPath: string;
  keyPath: string;
  fingerprint: string;
  expiresAt: string;
  subjectAltNames: string[];
  mode: Exclude<TlsMode, 'DISABLED'>;
  generated: boolean;
}

export interface TlsStatusSnapshot {
  enabled: boolean;
  active: boolean;
  protocol: string;
  port: number;
  mode: TlsMode;
  fingerprint: string | null;
  expiresAt: string | null;
  subjectAltNames: string[];
  certPath: string | null;
}

type TlsReloadListener = (materials: { key: string; cert: string; fingerprint: string }) => void;

const TEN_YEARS_MS = 10 * 365.25 * 24 * 60 * 60 * 1000;

let tlsReloadListener: TlsReloadListener | null = null;
let tlsServerActive = false;

export function getDefaultCertPaths(dataDir: string): { certDir: string; certPath: string; keyPath: string } {
  const certDir = path.join(dataDir, 'certs');
  return {
    certDir,
    certPath: path.join(certDir, 'cert.pem'),
    keyPath: path.join(certDir, 'key.pem'),
  };
}

export function collectSubjectAltNames(
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces(),
): Array<{ type: 2 | 7; value?: string; ip?: string }> {
  const altNames: Array<{ type: 2 | 7; value?: string; ip?: string }> = [
    { type: 2, value: 'localhost' },
    { type: 7, ip: '127.0.0.1' },
    { type: 7, ip: '::1' },
  ];
  const seen = new Set(['localhost', '127.0.0.1', '::1']);

  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.internal || !info.address || seen.has(info.address)) continue;
      seen.add(info.address);
      altNames.push({ type: 7, ip: info.address });
    }
  }
  return altNames;
}

export function readCertMetadata(pem: string): {
  fingerprint: string;
  expiresAt: string;
  subjectAltNames: string[];
} {
  const x509 = new crypto.X509Certificate(pem);
  const rawSans = x509.subjectAltName ?? '';
  const subjectAltNames = rawSans
    .split(',')
    .map((entry) => entry.trim().replace(/^(DNS|IP Address):/i, ''))
    .filter(Boolean);

  return {
    fingerprint: x509.fingerprint256,
    expiresAt: x509.validToDate.toISOString(),
    subjectAltNames,
  };
}

function persistKeyPair(cert: string, key: string, certPath: string, keyPath: string): void {
  fs.mkdirSync(path.dirname(certPath), { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.dirname(keyPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(certPath, cert, { mode: 0o600 });
  fs.writeFileSync(keyPath, key, { mode: 0o600 });
  fs.chmodSync(path.dirname(certPath), 0o700);
  fs.chmodSync(certPath, 0o600);
  fs.chmodSync(keyPath, 0o600);
}

export function registerTlsReloadListener(listener: TlsReloadListener): void {
  tlsReloadListener = listener;
}

export function setTlsServerActive(active: boolean): void {
  tlsServerActive = active;
}

export function isTlsServerActive(): boolean {
  return tlsServerActive;
}

export async function generateAndPersistCertificate(
  dataDir: string,
  commonName = 'HermitCloud Self-Signed',
): Promise<TlsMaterials> {
  const altNames = collectSubjectAltNames();
  const pems = await selfsigned.generate([{ name: 'commonName', value: commonName }], {
    keyType: 'ec',
    curve: 'P-256',
    algorithm: 'sha256',
    notAfterDate: new Date(Date.now() + TEN_YEARS_MS),
    extensions: [
      { name: 'basicConstraints', cA: false, critical: true },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, critical: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames, critical: false },
    ],
  });

  const { certPath, keyPath } = getDefaultCertPaths(dataDir);
  persistKeyPair(pems.cert, pems.private, certPath, keyPath);
  const meta = readCertMetadata(pems.cert);

  if (tlsReloadListener) {
    try {
      tlsReloadListener({ cert: pems.cert, key: pems.private, fingerprint: meta.fingerprint });
    } catch (err) {
      console.error('[TLS] Failed to hot-reload active HTTPS context:', err);
    }
  }

  return {
    key: pems.private,
    cert: pems.cert,
    certPath,
    keyPath,
    fingerprint: meta.fingerprint,
    expiresAt: meta.expiresAt,
    subjectAltNames: meta.subjectAltNames,
    mode: 'SELF_SIGNED',
    generated: true,
  };
}

export async function ensureTlsMaterials(opts: {
  dataDir: string;
  certPath?: string;
  keyPath?: string;
}): Promise<TlsMaterials> {
  const byoCert = opts.certPath?.trim();
  const byoKey = opts.keyPath?.trim();

  if (byoCert || byoKey) {
    if (!byoCert || !byoKey) {
      throw new Error('TLS_CERT_PATH and TLS_KEY_PATH must both be set together.');
    }
    const cert = fs.readFileSync(byoCert, 'utf8');
    const key = fs.readFileSync(byoKey, 'utf8');
    const meta = readCertMetadata(cert);
    return {
      key,
      cert,
      certPath: byoCert,
      keyPath: byoKey,
      fingerprint: meta.fingerprint,
      expiresAt: meta.expiresAt,
      subjectAltNames: meta.subjectAltNames,
      mode: 'BYO_CERT',
      generated: false,
    };
  }

  const defaults = getDefaultCertPaths(opts.dataDir);
  if (fs.existsSync(defaults.certPath) && fs.existsSync(defaults.keyPath)) {
    const cert = fs.readFileSync(defaults.certPath, 'utf8');
    const key = fs.readFileSync(defaults.keyPath, 'utf8');
    const meta = readCertMetadata(cert);
    return {
      key,
      cert,
      certPath: defaults.certPath,
      keyPath: defaults.keyPath,
      fingerprint: meta.fingerprint,
      expiresAt: meta.expiresAt,
      subjectAltNames: meta.subjectAltNames,
      mode: 'SELF_SIGNED',
      generated: false,
    };
  }

  return generateAndPersistCertificate(opts.dataDir);
}

export function getTlsRuntimeStatus(config: RuntimeConfig): TlsStatusSnapshot {
  if (!config.tlsEnabled) {
    return {
      enabled: false,
      active: false,
      protocol: 'HTTP/1.1',
      port: config.port,
      mode: 'DISABLED',
      fingerprint: null,
      expiresAt: null,
      subjectAltNames: [],
      certPath: null,
    };
  }

  const isByo = Boolean(config.tlsCertPath && config.tlsKeyPath);
  const certPath = isByo ? config.tlsCertPath! : getDefaultCertPaths(config.dataDir).certPath;
  const mode: TlsMode = isByo ? 'BYO_CERT' : 'SELF_SIGNED';
  let fingerprint: string | null = null;
  let expiresAt: string | null = null;
  let subjectAltNames: string[] = [];

  if (fs.existsSync(certPath)) {
    try {
      const meta = readCertMetadata(fs.readFileSync(certPath, 'utf8'));
      fingerprint = meta.fingerprint;
      expiresAt = meta.expiresAt;
      subjectAltNames = meta.subjectAltNames;
    } catch {
      // Leave null if unreadable
    }
  }

  return {
    enabled: true,
    active: tlsServerActive,
    protocol: config.tlsMinVersion === 'TLSv1.2' ? 'TLS 1.2+' : 'TLS 1.3',
    port: config.port,
    mode,
    fingerprint,
    expiresAt,
    subjectAltNames,
    certPath,
  };
}
