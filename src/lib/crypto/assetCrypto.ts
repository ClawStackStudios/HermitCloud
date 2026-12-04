/**
 * HermitCloud Per-Asset Envelope & Chunked Stream Encryption (`HC-STREAM-v1`)
 *
 * Architecture:
 * - Each photo/video receives a random 32-byte File Encryption Key (`FEK`).
 * - `FEK` is wrapped in SQLite under the owner's `ShellKey` (and optionally re-wrapped
 *   under a URL-fragment `ShareKey` for zero-knowledge public links).
 * - Three isolated HKDF subkeys derive from `FEK`:
 *   1. `orig`  -> `HC-STREAM-v1` 4 MB chunked AES-GCM-256 stream for original media
 *   2. `thumb` -> `HC-STREAM-v1` stream for the 360px WebP thumbnail
 *   3. `meta`  -> Layer 1 JSON envelope sealing `thumbHash`, GPS coordinates, and EXIF details
 * - Deduplication uses a keyed chained `HMAC-SHA256` derived from `hu-` so re-uploading
 *   identical files skips upload without leaking raw SHA-256 hashes to the server.
 */

import { bytesToBase64, base64ToBytes, bytesToHex, randomBytes } from './keyGen.js';
import {
  type ShellKey,
  ShellCryptionError,
  aesGcmOpenBytes,
  aesGcmSealBytes,
  decryptEnvelope,
  deriveHkdfKey,
  encryptEnvelope,
  importRawAesKey,
} from './shellCryption.js';
import { hkdfSha256, hmacSha256 } from './webCryptoFallback.js';

export const DEFAULT_PLAIN_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MiB
export const STREAM_HEADER_BYTES = 20; // 4B magic "HC01" + 4B uint32 chunkSize + 12B baseNonce
export const GCM_TAG_BYTES = 16;

const STREAM_MAGIC = new Uint8Array([0x48, 0x43, 0x30, 0x31]); // "HC01"

export type AssetSubkeyPurpose = 'orig' | 'thumb' | 'meta';

export interface PrivateAssetMeta {
  thumbHash?: string;
  description?: string;
  latitude?: number;
  longitude?: number;
  make?: string;
  model?: string;
  lens?: string;
  fNumber?: number;
  exposureTime?: string;
  iso?: number;
  originalCapturedIso?: string;
}

export function generateAssetFek(): Uint8Array {
  return randomBytes(32);
}

export async function wrapAssetFek(fek: Uint8Array, shellKey: ShellKey, assetId: string): Promise<string> {
  if (fek.byteLength !== 32) throw new ShellCryptionError('FEK must be 32 bytes');
  return encryptEnvelope(bytesToBase64(fek), shellKey, `assets_fek:${assetId}`);
}

export async function unwrapAssetFek(wrappedFek: string, shellKey: ShellKey, assetId: string): Promise<Uint8Array> {
  const b64 = await decryptEnvelope(wrappedFek, shellKey, `assets_fek:${assetId}`);
  const bytes = base64ToBytes(b64);
  if (bytes.byteLength !== 32) throw new ShellCryptionError('Unwrapped FEK has invalid byte length');
  return bytes;
}

export async function deriveShareKey(shareSecret: string, shareToken: string, forceFallback = false): Promise<ShellKey> {
  return deriveHkdfKey(shareSecret, shareToken, 'hermitcloud-share-v1', forceFallback);
}

export async function wrapFekForShare(
  fek: Uint8Array,
  shareKey: ShellKey,
  shareId: string,
  assetId: string,
): Promise<string> {
  if (fek.byteLength !== 32) throw new ShellCryptionError('FEK must be 32 bytes');
  return encryptEnvelope(bytesToBase64(fek), shareKey, `share_fek:${shareId}:${assetId}`);
}

export async function unwrapFekFromShare(
  wrappedFek: string,
  shareKey: ShellKey,
  shareId: string,
  assetId: string,
): Promise<Uint8Array> {
  const b64 = await decryptEnvelope(wrappedFek, shareKey, `share_fek:${shareId}:${assetId}`);
  const bytes = base64ToBytes(b64);
  if (bytes.byteLength !== 32) throw new ShellCryptionError('Unwrapped share FEK has invalid byte length');
  return bytes;
}

export async function deriveAssetSubkey(
  fek: Uint8Array,
  assetId: string,
  purpose: AssetSubkeyPurpose,
  forceFallback = false,
): Promise<ShellKey> {
  if (fek.byteLength !== 32) throw new ShellCryptionError('FEK must be 32 bytes');
  const enc = new TextEncoder();
  const raw = hkdfSha256(fek, enc.encode(assetId), enc.encode(`hc-asset-${purpose}-v1`), 32);
  return importRawAesKey(raw, forceFallback);
}

export async function encryptPrivateMeta(
  meta: PrivateAssetMeta,
  fek: Uint8Array,
  assetId: string,
  forceFallback = false,
): Promise<string> {
  const metaKey = await deriveAssetSubkey(fek, assetId, 'meta', forceFallback);
  return encryptEnvelope(JSON.stringify(meta), metaKey, `assets_meta:${assetId}`);
}

export async function decryptPrivateMeta(
  envelopeJson: string,
  fek: Uint8Array,
  assetId: string,
  forceFallback = false,
): Promise<PrivateAssetMeta> {
  const metaKey = await deriveAssetSubkey(fek, assetId, 'meta', forceFallback);
  const rawJson = await decryptEnvelope(envelopeJson, metaKey, `assets_meta:${assetId}`);
  const parsed = JSON.parse(rawJson);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ShellCryptionError('Decrypted private metadata is not an object');
  }
  return parsed as PrivateAssetMeta;
}

export async function encryptSanitizedShareMeta(
  meta: PrivateAssetMeta,
  shareKey: ShellKey,
  shareId: string,
  assetId: string,
  includeExif: boolean,
): Promise<string> {
  const clean: PrivateAssetMeta = includeExif
    ? meta
    : {
        thumbHash: meta.thumbHash,
        description: meta.description,
      };
  return encryptEnvelope(JSON.stringify(clean), shareKey, `share_meta:${shareId}:${assetId}`);
}

export async function decryptSanitizedShareMeta(
  envelopeJson: string,
  shareKey: ShellKey,
  shareId: string,
  assetId: string,
): Promise<PrivateAssetMeta> {
  const raw = await decryptEnvelope(envelopeJson, shareKey, `share_meta:${shareId}:${assetId}`);
  return JSON.parse(raw) as PrivateAssetMeta;
}

export function deriveChunkNonce(baseNonce: Uint8Array, chunkIndex: number): Uint8Array {
  const iv = new Uint8Array(12);
  iv.set(baseNonce.subarray(0, 12));
  const idx = chunkIndex >>> 0;
  iv[8] ^= (idx >>> 24) & 0xff;
  iv[9] ^= (idx >>> 16) & 0xff;
  iv[10] ^= (idx >>> 8) & 0xff;
  iv[11] ^= idx & 0xff;
  return iv;
}

export function createStreamHeader(plainChunkSize: number = DEFAULT_PLAIN_CHUNK_BYTES): {
  header: Uint8Array;
  baseNonce: Uint8Array;
  plainChunkSize: number;
} {
  if (!Number.isInteger(plainChunkSize) || plainChunkSize < 1024 || plainChunkSize > 64 * 1024 * 1024) {
    throw new ShellCryptionError('Invalid stream chunk size');
  }
  const baseNonce = randomBytes(12);
  const header = new Uint8Array(STREAM_HEADER_BYTES);
  header.set(STREAM_MAGIC, 0);
  const view = new DataView(header.buffer);
  view.setUint32(4, plainChunkSize, false);
  header.set(baseNonce, 8);
  return { header, baseNonce, plainChunkSize };
}

export function parseStreamHeader(headerBytes: Uint8Array): {
  baseNonce: Uint8Array;
  plainChunkSize: number;
} {
  if (headerBytes.byteLength < STREAM_HEADER_BYTES) {
    throw new ShellCryptionError('Stream truncated before HC01 header completed');
  }
  for (let i = 0; i < 4; i++) {
    if (headerBytes[i] !== STREAM_MAGIC[i]) {
      throw new ShellCryptionError('Unrecognized ciphertext stream magic (expected HC01)');
    }
  }
  const view = new DataView(headerBytes.buffer, headerBytes.byteOffset, STREAM_HEADER_BYTES);
  const plainChunkSize = view.getUint32(4, false);
  if (plainChunkSize < 1024 || plainChunkSize > 64 * 1024 * 1024) {
    throw new ShellCryptionError('Corrupt stream chunk size in HC01 header');
  }
  const baseNonce = new Uint8Array(12);
  baseNonce.set(headerBytes.subarray(8, 20));
  return { baseNonce, plainChunkSize };
}

export async function encryptStreamChunk(params: {
  subkey: ShellKey;
  baseNonce: Uint8Array;
  blobId: string;
  chunkIndex: number;
  isFinal: boolean;
  plaintext: Uint8Array;
}): Promise<Uint8Array> {
  const iv = deriveChunkNonce(params.baseNonce, params.chunkIndex);
  const aad = new TextEncoder().encode(`${params.blobId}:${params.chunkIndex}:${params.isFinal ? 1 : 0}`);
  return aesGcmSealBytes(params.plaintext, params.subkey, iv, aad);
}

export async function decryptStreamChunk(params: {
  subkey: ShellKey;
  baseNonce: Uint8Array;
  blobId: string;
  chunkIndex: number;
  isFinal: boolean;
  ciphertextWithTag: Uint8Array;
}): Promise<Uint8Array> {
  const iv = deriveChunkNonce(params.baseNonce, params.chunkIndex);
  const aad = new TextEncoder().encode(`${params.blobId}:${params.chunkIndex}:${params.isFinal ? 1 : 0}`);
  return aesGcmOpenBytes(params.ciphertextWithTag, params.subkey, iv, aad);
}

/** Encrypt an entire byte buffer into a self-contained `HC01` chunked stream. */
export async function encryptWholeStream(
  plaintext: Uint8Array,
  subkey: ShellKey,
  blobId: string,
  plainChunkSize: number = DEFAULT_PLAIN_CHUNK_BYTES,
): Promise<Uint8Array> {
  const { header, baseNonce } = createStreamHeader(plainChunkSize);
  const totalChunks = Math.max(1, Math.ceil(plaintext.byteLength / plainChunkSize));
  const encryptedChunks: Uint8Array[] = [header];
  let totalBytes = header.byteLength;

  for (let i = 0; i < totalChunks; i++) {
    const start = i * plainChunkSize;
    const end = Math.min(start + plainChunkSize, plaintext.byteLength);
    const slice = plaintext.subarray(start, end);
    const encChunk = await encryptStreamChunk({
      subkey,
      baseNonce,
      blobId,
      chunkIndex: i,
      isFinal: i === totalChunks - 1,
      plaintext: slice,
    });
    encryptedChunks.push(encChunk);
    totalBytes += encChunk.byteLength;
  }

  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of encryptedChunks) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/** Decrypt a self-contained `HC01` chunked stream; detects chunk swaps and tail truncation. */
export async function decryptWholeStream(
  encryptedStream: Uint8Array,
  subkey: ShellKey,
  blobId: string,
): Promise<Uint8Array> {
  const { baseNonce, plainChunkSize } = parseStreamHeader(encryptedStream);
  const encryptedChunkStride = plainChunkSize + GCM_TAG_BYTES;
  const body = encryptedStream.subarray(STREAM_HEADER_BYTES);
  if (body.byteLength < GCM_TAG_BYTES) {
    throw new ShellCryptionError('Encrypted stream missing authenticated payload');
  }

  const totalChunks = Math.ceil(body.byteLength / encryptedChunkStride);
  const plainParts: Uint8Array[] = [];
  let plainTotal = 0;

  for (let i = 0; i < totalChunks; i++) {
    const start = i * encryptedChunkStride;
    const end = Math.min(start + encryptedChunkStride, body.byteLength);
    const ctSlice = body.subarray(start, end);
    const isFinal = i === totalChunks - 1;
    const pt = await decryptStreamChunk({
      subkey,
      baseNonce,
      blobId,
      chunkIndex: i,
      isFinal,
      ciphertextWithTag: ctSlice,
    });
    plainParts.push(pt);
    plainTotal += pt.byteLength;
  }

  const out = new Uint8Array(plainTotal);
  let offset = 0;
  for (const part of plainParts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/** Derive the owner's 32-byte deduplication HMAC key from `hu-` + `userUuid`. */
export function deriveDedupKey(huKey: string, userUuid: string): Uint8Array {
  const enc = new TextEncoder();
  return hkdfSha256(enc.encode(huKey), enc.encode(userUuid), enc.encode('hermitcloud-dedup-hmac-v1'), 32);
}

/**
 * Compute keyed deduplication digest in bounded 4 MB chunks so multi-GB videos
 * never allocate contiguous memory.
 */
export function computeDedupHmacFromChunks(dedupKey: Uint8Array, chunks: Iterable<Uint8Array>): string {
  const chunkMacs: Uint8Array[] = [];
  let totalBytes = 0;
  let index = 0;
  for (const chunk of chunks) {
    const prefix = new Uint8Array(4 + chunk.byteLength);
    new DataView(prefix.buffer).setUint32(0, index++, false);
    prefix.set(chunk, 4);
    chunkMacs.push(hmacSha256(dedupKey, prefix));
    totalBytes += chunk.byteLength;
  }
  const summary = new Uint8Array(chunkMacs.length * 32 + 8);
  for (let i = 0; i < chunkMacs.length; i++) {
    summary.set(chunkMacs[i], i * 32);
  }
  const view = new DataView(summary.buffer);
  view.setUint32(chunkMacs.length * 32, Math.floor(totalBytes / 0x100000000), false);
  view.setUint32(chunkMacs.length * 32 + 4, totalBytes >>> 0, false);
  return bytesToHex(hmacSha256(dedupKey, summary));
}

export function computeDedupHmacBuffer(
  dedupKey: Uint8Array,
  bytes: Uint8Array,
  chunkSize: number = DEFAULT_PLAIN_CHUNK_BYTES,
): string {
  const slices: Uint8Array[] = [];
  if (bytes.byteLength === 0) {
    slices.push(new Uint8Array(0));
  } else {
    for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
      slices.push(bytes.subarray(offset, Math.min(offset + chunkSize, bytes.byteLength)));
    }
  }
  return computeDedupHmacFromChunks(dedupKey, slices);
}

/**
 * Streaming async variant for browser `File.slice()` so multi-GB videos
 * never retain more than one 4 MB chunk in heap at a time.
 */
export async function computeDedupHmacFromAsyncChunks(
  dedupKey: Uint8Array,
  chunks: AsyncIterable<Uint8Array>,
): Promise<string> {
  const chunkMacs: Uint8Array[] = [];
  let totalBytes = 0;
  let index = 0;
  for await (const chunk of chunks) {
    const prefix = new Uint8Array(4 + chunk.byteLength);
    new DataView(prefix.buffer).setUint32(0, index++, false);
    prefix.set(chunk, 4);
    chunkMacs.push(hmacSha256(dedupKey, prefix));
    totalBytes += chunk.byteLength;
  }
  const summary = new Uint8Array(chunkMacs.length * 32 + 8);
  for (let i = 0; i < chunkMacs.length; i++) {
    summary.set(chunkMacs[i], i * 32);
  }
  const view = new DataView(summary.buffer);
  view.setUint32(chunkMacs.length * 32, Math.floor(totalBytes / 0x100000000), false);
  view.setUint32(chunkMacs.length * 32 + 4, totalBytes >>> 0, false);
  return bytesToHex(hmacSha256(dedupKey, summary));
}
