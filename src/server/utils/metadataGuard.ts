/**
 * MetadataGuard Registry & Double-Encryption Firewall
 *
 * Governs which columns Layer 2 (`HC-META`) may encrypt/decrypt.
 *
 * FIREWALL INVARIANT:
 * Layer 1 client-ShellCrypted columns (`wrapped_fek`, `private_exif`,
 * `share_wrapped_fek`, `share_sanitized_meta`) are NEVER registered here.
 * They remain mathematically opaque zero-knowledge envelopes.
 */

import { type FieldCipher, isMetaEncrypted } from './fieldEncryption.js';

export const METADATA_COLUMNS: Record<string, readonly string[]> = {
  users: ['display_name', 'avatar_data'] as const,
  assets: ['file_name', 'mime_type', 'camera_label', 'tags'] as const,
  albums: ['title', 'description'] as const,
  share_links: ['title_public'] as const,
  notifications: ['title', 'message', 'metadata_json'] as const,
};

export const FIREWALL_FORBIDDEN_COLUMNS = new Set([
  'wrapped_fek',
  'private_exif',
  'share_wrapped_fek',
  'share_sanitized_meta',
]);

export function prepareWrite<T extends Record<string, unknown>>(
  tableName: string,
  row: T,
  cipher: FieldCipher | null,
): T {
  if (!cipher) return row;
  const cols = METADATA_COLUMNS[tableName];
  if (!cols) return row;

  const out: Record<string, unknown> = { ...row };
  for (const col of cols) {
    if (FIREWALL_FORBIDDEN_COLUMNS.has(col)) {
      throw new Error(`[MetadataGuard] Security violation: column "${col}" is Layer-1 protected`);
    }
    const val = out[col];
    if (typeof val === 'string' && val.length > 0 && !isMetaEncrypted(val)) {
      out[col] = cipher.encrypt(val, `${tableName}:${col}`);
    }
  }
  return out as T;
}

export function prepareRead<T extends Record<string, unknown>>(
  tableName: string,
  row: T,
  cipher: FieldCipher | null,
): T {
  if (!cipher) return row;
  const cols = METADATA_COLUMNS[tableName];
  if (!cols) return row;

  const out: Record<string, unknown> = { ...row };
  for (const col of cols) {
    const val = out[col];
    if (typeof val === 'string' && isMetaEncrypted(val)) {
      out[col] = cipher.decrypt(val, `${tableName}:${col}`);
    }
  }
  return out as T;
}

export function prepareReadAll<T extends Record<string, unknown>>(
  tableName: string,
  rows: T[],
  cipher: FieldCipher | null,
): T[] {
  if (!cipher || rows.length === 0) return rows;
  return rows.map((row) => prepareRead(tableName, row, cipher));
}
