/**
 * Layer 2 Per-Row Metadata Encryption (`HC-META`)
 *
 * Encrypts server-searchable metadata columns with `HC-META` so offline SQLite copies reveal zero plaintext.
 * (`file_name`, `mime_type`, `camera_label`, `tags`, `title`, `description`)
 * at rest in SQLite using AES-256-GCM derived from `DB_ENCRYPTION_KEY`.
 *
 * Distinct `alg: "HC-META"` envelope ensures Layer 2 never collides with
 * Layer 1 client-side `ShellCryption` (`alg: "AES-GCM-256"`).
 */

import crypto from 'node:crypto';

const ALG = 'HC-META';
const IV_BYTES = 12;
const KEY_BYTES = 32;
const HKDF_SALT = 'hermitcloud-metadata-encryption-v1';
const HKDF_INFO = 'hc-meta-aes-256-gcm';

export interface FieldCipher {
  encrypt: (plaintext: string, aad?: string) => string;
  decrypt: (envelope: string, aad?: string) => string;
  readonly isActive: true;
}

interface MetaEnvelope {
  v: 1;
  alg: typeof ALG;
  iv: string;
  ct: string;
}

export function deriveMetadataKey(encryptionKeyB64: string): Buffer {
  const normalized = encryptionKeyB64.trim().replace(/-/g, '+').replace(/_/g, '/');
  const rawKey = Buffer.from(normalized, 'base64');
  if (rawKey.byteLength < 32) {
    throw new Error(`[FieldEncryption] DB_ENCRYPTION_KEY requires >= 32 bytes (got ${rawKey.byteLength})`);
  }
  return Buffer.from(crypto.hkdfSync('sha256', rawKey, HKDF_SALT, HKDF_INFO, KEY_BYTES));
}

export function isMetaEncrypted(value: unknown): boolean {
  if (typeof value !== 'string' || !value.startsWith('{')) return false;
  try {
    const parsed = JSON.parse(value);
    return parsed?.alg === ALG && parsed?.v === 1;
  } catch {
    return false;
  }
}

export function encryptMetaField(plaintext: string, key: Buffer, aad?: string): string {
  if (!plaintext) return plaintext;
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) cipher.setAAD(Buffer.from(aad, 'utf8'));
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope: MetaEnvelope = {
    v: 1,
    alg: ALG,
    iv: iv.toString('base64'),
    ct: Buffer.concat([enc, tag]).toString('base64'),
  };
  return JSON.stringify(envelope);
}

export function decryptMetaField(envelope: string, key: Buffer, aad?: string): string {
  if (!envelope) return envelope;
  let parsed: Partial<MetaEnvelope>;
  try {
    parsed = JSON.parse(envelope);
  } catch {
    return envelope;
  }
  if (!parsed || parsed.alg !== ALG || typeof parsed.iv !== 'string' || typeof parsed.ct !== 'string') {
    return envelope;
  }
  const ctWithTag = Buffer.from(parsed.ct, 'base64');
  if (ctWithTag.byteLength < 16) {
    throw new Error('[FieldEncryption] Corrupted HC-META ciphertext');
  }
  const iv = Buffer.from(parsed.iv, 'base64');
  const enc = ctWithTag.subarray(0, ctWithTag.byteLength - 16);
  const tag = ctWithTag.subarray(ctWithTag.byteLength - 16);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  if (aad) decipher.setAAD(Buffer.from(aad, 'utf8'));
  const plain = Buffer.concat([decipher.update(enc), decipher.final()]);
  return plain.toString('utf8');
}

export function createFieldCipher(encryptionKey?: string): FieldCipher | null {
  if (!encryptionKey || !encryptionKey.trim()) return null;
  const key = deriveMetadataKey(encryptionKey);
  return {
    encrypt: (pt, aad) => encryptMetaField(pt, key, aad),
    decrypt: (env, aad) => decryptMetaField(env, key, aad),
    isActive: true,
  };
}
