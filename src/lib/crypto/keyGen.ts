/**
 * ClawStack Studios Key Hierarchy & Encoding Utilities
 *
 * - `hu-` + 64 base62 chars (67 total): Human ClawKey (identity + ShellCryption seed)
 * - `lb-` + 64 base62 chars (67 total): Scoped LobsterKey (Layer 2 metadata agent access)
 * - `api-` + 32 base62 chars (36 total): Ephemeral session bearer token
 */

import { sha256 } from './webCryptoFallback.js';

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export const CLAW_KEY_RE = /^hu-[0-9A-Za-z]{64}$/;
export const LOBSTER_KEY_RE = /^lb-[0-9A-Za-z]{64}$/;
export const API_TOKEN_RE = /^api-[0-9A-Za-z]{32}$/;
export const SHARE_KEY_RE = /^[0-9A-Za-z]{44}$/;

export function randomBytes(length: number): Uint8Array {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const out = new Uint8Array(length);
    // WebCrypto getRandomValues caps single call at 65536 bytes
    for (let offset = 0; offset < length; offset += 65536) {
      const slice = out.subarray(offset, Math.min(offset + 65536, length));
      crypto.getRandomValues(slice);
    }
    return out;
  }
  throw new Error('Cryptographically secure random number generator is unavailable');
}

/** Unbiased rejection-sampled Base62 generator (248 = 62 * 4 eliminates modulo bias). */
export function generateBase62(length: number): string {
  const chars: string[] = [];
  while (chars.length < length) {
    const batch = randomBytes(Math.max(64, (length - chars.length) * 2));
    for (let i = 0; i < batch.length && chars.length < length; i++) {
      const byte = batch[i];
      if (byte < 248) {
        chars.push(BASE62[byte % 62]);
      }
    }
  }
  return chars.join('');
}

export function generateClawKey(): string {
  return `hu-${generateBase62(64)}`;
}

export function generateLobsterKey(): string {
  return `lb-${generateBase62(64)}`;
}

export function generateApiToken(): string {
  return `api-${generateBase62(32)}`;
}

export function generateShareSecret(): string {
  return generateBase62(44);
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = bytesToHex(b);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export async function sha256Bytes(input: string | Uint8Array): Promise<Uint8Array> {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const buf = await crypto.subtle.digest('SHA-256', copy.buffer);
      return new Uint8Array(buf);
    } catch {
      // Fall through to pure-TS SHA-256 on restricted origins
    }
  }
  return sha256(bytes);
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  return bytesToHex(await sha256Bytes(input));
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    for (let j = 0; j < sub.length; j++) {
      binary += String.fromCharCode(sub[j]);
    }
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(base64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
