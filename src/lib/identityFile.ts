/**
 * HermitCloud Identity File (`hermitcloud_identity_<username>.json`)
 *
 * DOM-free validation/serialization core so `node:test` verifies every branch,
 * paired with a browser-only `downloadIdentityFile` trigger used during `/setup`.
 */

import { CLAW_KEY_RE } from './crypto/keyGen.js';

export interface IdentityFile {
  username: string;
  uuid: string;
  /** Plaintext `hu-` ClawKey. Never persisted or transmitted unhashed to the server. */
  token: string;
  createdAt?: string;
}

export const MAX_IDENTITY_FILE_BYTES = 64 * 1024;
const MAX_FIELD_LEN = 128;

export class IdentityFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IdentityFileError';
  }
}

function cleanRequiredString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new IdentityFileError(`${field} must be a string`);
  const trimmed = value.trim();
  if (!trimmed) throw new IdentityFileError(`${field} is required`);
  if (trimmed.length > MAX_FIELD_LEN) throw new IdentityFileError(`${field} exceeds max length`);
  return trimmed;
}

export function parseIdentityFile(value: unknown): IdentityFile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new IdentityFileError('Identity file must be a JSON object');
  }
  const record = value as Record<string, unknown>;
  const username = cleanRequiredString(record.username, 'username');
  const uuid = cleanRequiredString(record.uuid, 'uuid');
  const token = typeof record.token === 'string' ? record.token.trim() : '';
  if (!CLAW_KEY_RE.test(token)) {
    throw new IdentityFileError('token must be a valid hu- ClawKey (hu- + 64 Base62 chars)');
  }
  const out: IdentityFile = { username, uuid, token };
  if (record.createdAt !== undefined) {
    if (typeof record.createdAt !== 'string' || !record.createdAt.trim()) {
      throw new IdentityFileError('createdAt must be a non-empty string when provided');
    }
    out.createdAt = record.createdAt.trim();
  }
  return out;
}

export function parseIdentityFileText(text: string): IdentityFile {
  if (new TextEncoder().encode(text).byteLength > MAX_IDENTITY_FILE_BYTES) {
    throw new IdentityFileError('Identity file exceeds 64 KB limit');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new IdentityFileError('Identity file is not valid JSON');
  }
  return parseIdentityFile(parsed);
}

export function buildIdentityFile(input: {
  username: string;
  uuid: string;
  token: string;
  createdAt?: string;
}): IdentityFile {
  return parseIdentityFile({
    username: input.username,
    uuid: input.uuid,
    token: input.token,
    createdAt: input.createdAt ?? new Date().toISOString(),
  });
}

export function serializeIdentityFile(identity: IdentityFile): string {
  return JSON.stringify(identity, null, 2);
}

export function identityFileName(username: string): string {
  const safe = username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'owner';
  return `hermitcloud_identity_${safe}.json`;
}

export function downloadIdentityFile(identity: IdentityFile): void {
  const blob = new Blob([serializeIdentityFile(identity)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = identityFileName(identity.username);
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
