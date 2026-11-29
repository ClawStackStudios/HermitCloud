/**
 * HermitCloud Layer 1 ShellCryption Engine
 *
 * Derives non-extractable AES-GCM-256 keys via HKDF-SHA256 from `hu-` ClawKeys
 * (or URL-fragment ShareKeys) with transparent fallback for plain-HTTP LAN origins.
 * Strictly fail-closed on malformed JSON, missing fields, AAD mismatch, or GCM tag failure.
 */

import { bytesToBase64, base64ToBytes, randomBytes } from './keyGen.js';
import { hkdfSha256, aesGcmEncrypt, aesGcmDecrypt } from './webCryptoFallback.js';

export const HERMITCLOUD_HKDF_INFO = 'hermitcloud-shellcryption-v1';

export interface ShellKeyFallback {
  readonly _rawKey: Uint8Array;
  readonly type: 'secret';
  readonly extractable: false;
  readonly algorithm: { readonly name: 'AES-GCM'; readonly length: 256 };
}

export type ShellKey = CryptoKey | ShellKeyFallback;

export interface EncryptedEnvelopeV1 {
  v: 1;
  alg: 'AES-GCM-256';
  iv: string;
  ct: string;
  aad: string;
}

export class ShellCryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShellCryptionError';
  }
}

function isFallbackKey(key: ShellKey): key is ShellKeyFallback {
  return typeof key === 'object' && key !== null && '_rawKey' in key;
}

export function hasNativeSubtle(): boolean {
  return (
    typeof crypto !== 'undefined' &&
    typeof crypto.subtle !== 'undefined' &&
    typeof crypto.subtle.importKey === 'function' &&
    typeof crypto.subtle.encrypt === 'function' &&
    typeof crypto.subtle.decrypt === 'function'
  );
}

/** Import raw 32-byte key material into a WebCrypto AES-GCM key or pure-TS fallback handle. */
export async function importRawAesKey(raw32Bytes: Uint8Array, forceFallback = false): Promise<ShellKey> {
  if (raw32Bytes.byteLength !== 32) {
    throw new ShellCryptionError(`AES-GCM-256 requires exactly 32 key bytes (got ${raw32Bytes.byteLength})`);
  }
  if (!forceFallback && hasNativeSubtle()) {
    try {
      const copy = new Uint8Array(32);
      copy.set(raw32Bytes);
      return await crypto.subtle.importKey(
        'raw',
        copy.buffer,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      );
    } catch {
      // Fall through to fallback engine
    }
  }
  const keyCopy = new Uint8Array(32);
  keyCopy.set(raw32Bytes);
  return {
    _rawKey: keyCopy,
    type: 'secret',
    extractable: false,
    algorithm: { name: 'AES-GCM', length: 256 },
  };
}

/** Derive an AES-GCM-256 ShellKey via HKDF-SHA256. */
export async function deriveHkdfKey(
  ikmString: string,
  saltString: string,
  infoString: string = HERMITCLOUD_HKDF_INFO,
  forceFallback = false,
): Promise<ShellKey> {
  if (!ikmString || !saltString) {
    throw new ShellCryptionError('Key derivation requires non-empty input key material and salt');
  }
  const enc = new TextEncoder();
  const ikm = enc.encode(ikmString);
  const salt = enc.encode(saltString);
  const info = enc.encode(infoString);

  if (!forceFallback && hasNativeSubtle()) {
    try {
      const baseKey = await crypto.subtle.importKey('raw', ikm.buffer as ArrayBuffer, { name: 'HKDF' }, false, ['deriveKey']);
      return await crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: salt.buffer as ArrayBuffer, info: info.buffer as ArrayBuffer },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      );
    } catch {
      // Fall through to pure-TS HKDF
    }
  }

  const raw = hkdfSha256(ikm, salt, info, 32);
  return importRawAesKey(raw, true);
}

export async function deriveShellKey(huKey: string, userUuid: string, forceFallback = false): Promise<ShellKey> {
  return deriveHkdfKey(huKey, userUuid, HERMITCLOUD_HKDF_INFO, forceFallback);
}

export async function aesGcmSealBytes(
  plaintext: Uint8Array,
  key: ShellKey,
  iv12Bytes: Uint8Array,
  aadBytes: Uint8Array,
): Promise<Uint8Array> {
  if (iv12Bytes.byteLength !== 12) {
    throw new ShellCryptionError('AES-GCM requires a 12-byte IV');
  }
  if (isFallbackKey(key)) {
    return aesGcmEncrypt(key._rawKey, iv12Bytes, plaintext, aadBytes);
  }
  if (hasNativeSubtle()) {
    const ivBuf = new Uint8Array(12);
    ivBuf.set(iv12Bytes);
    const aadBuf = new Uint8Array(aadBytes.byteLength);
    aadBuf.set(aadBytes);
    const ptBuf = new Uint8Array(plaintext.byteLength);
    ptBuf.set(plaintext);
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: ivBuf.buffer, additionalData: aadBuf.buffer },
      key,
      ptBuf.buffer,
    );
    return new Uint8Array(ct);
  }
  throw new ShellCryptionError('No cryptographic engine available to encrypt');
}

export async function aesGcmOpenBytes(
  ciphertextWithTag: Uint8Array,
  key: ShellKey,
  iv12Bytes: Uint8Array,
  aadBytes: Uint8Array,
): Promise<Uint8Array> {
  if (iv12Bytes.byteLength !== 12) {
    throw new ShellCryptionError('AES-GCM requires a 12-byte IV');
  }
  try {
    if (isFallbackKey(key)) {
      return aesGcmDecrypt(key._rawKey, iv12Bytes, ciphertextWithTag, aadBytes);
    }
    if (hasNativeSubtle()) {
      const ivBuf = new Uint8Array(12);
      ivBuf.set(iv12Bytes);
      const aadBuf = new Uint8Array(aadBytes.byteLength);
      aadBuf.set(aadBytes);
      const ctBuf = new Uint8Array(ciphertextWithTag.byteLength);
      ctBuf.set(ciphertextWithTag);
      const pt = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: ivBuf.buffer, additionalData: aadBuf.buffer },
        key,
        ctBuf.buffer,
      );
      return new Uint8Array(pt);
    }
  } catch (err) {
    throw new ShellCryptionError(err instanceof Error ? err.message : 'AES-GCM decryption failed');
  }
  throw new ShellCryptionError('No cryptographic engine available to decrypt');
}

/** Seal a UTF-8 string into a JSON ShellCryption v1 envelope bound to `aad`. */
export async function encryptEnvelope(plaintext: string, key: ShellKey, aad: string): Promise<string> {
  const enc = new TextEncoder();
  const iv = randomBytes(12);
  const ct = await aesGcmSealBytes(enc.encode(plaintext), key, iv, enc.encode(aad));
  const env: EncryptedEnvelopeV1 = {
    v: 1,
    alg: 'AES-GCM-256',
    iv: bytesToBase64(iv),
    ct: bytesToBase64(ct),
    aad,
  };
  return JSON.stringify(env);
}

/** Open a JSON ShellCryption v1 envelope; fails closed on any tamper or AAD mismatch. */
export async function decryptEnvelope(envelopeJson: string, key: ShellKey, expectedAad: string): Promise<string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(envelopeJson);
  } catch {
    throw new ShellCryptionError('Invalid ShellCryption JSON envelope');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new ShellCryptionError('Malformed ShellCryption envelope');
  }
  const env = parsed as Partial<EncryptedEnvelopeV1>;
  if (env.v !== 1 || env.alg !== 'AES-GCM-256' || typeof env.iv !== 'string' || typeof env.ct !== 'string') {
    throw new ShellCryptionError('Unsupported ShellCryption envelope version or algorithm');
  }
  if (env.aad !== expectedAad) {
    throw new ShellCryptionError(`AAD mismatch: expected "${expectedAad}", got "${String(env.aad)}"`);
  }
  const iv = base64ToBytes(env.iv);
  const ct = base64ToBytes(env.ct);
  const pt = await aesGcmOpenBytes(ct, key, iv, new TextEncoder().encode(expectedAad));
  return new TextDecoder().decode(pt);
}
