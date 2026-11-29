/**
 * Owner Profile Persistence & Security Boundary Tests (`tests/profile-api.test.ts`)
 *
 * Verifies:
 * 1. `PATCH /api/auth/profile` persists Display Name & PNG/JPEG/WebP avatar via `0002_user_profile`
 * 2. Layer-2 `MetadataGuard` encrypts `display_name` & `avatar_data` at rest in SQLite
 * 3. `image/svg+xml` data URLs are strictly rejected (400) to prevent stored XSS
 * 4. Scoped `lb-` LobsterKeys cannot mutate owner profile (403 `requireHuman`)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { generateClawKey, generateUuid, sha256Hex } from '../src/lib/crypto/keyGen.js';
import { createApp } from '../src/server/app.js';
import type { RuntimeConfig } from '../src/server/config/storageConfig.js';
import { type DatabaseContext, openDatabases } from '../src/server/database/connection.js';
import { ShardedBlobStore } from '../src/server/storage/blobStore.js';
import { createFieldCipher, isMetaEncrypted } from '../src/server/utils/fieldEncryption.js';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('Owner Profile Persistence & OWASP Boundaries', () => {
  let tmpDir: string;
  let dbCtx: DatabaseContext;
  let server: Server;
  let baseUrl: string;
  let ownerUuid: string;
  let humanToken: string;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-profile-test-'));
    const config: RuntimeConfig = {
      nodeEnv: 'test',
      port: 0,
      dataDir: tmpDir,
      disableSignups: true,
      adminTokenValid: false,
      libraryQuotaBytes: 10 * 1024 * 1024,
      maxAssetBytes: 10 * 1024 * 1024,
      maxChunkBytes: 4 * 1024 * 1024,
      tokenTtlMs: 3600_000,
      corsOrigin: '',
      trustProxy: false,
      dbEncryptionKey: 'b'.repeat(64),
    };

    dbCtx = openDatabases(tmpDir);
    const blobStore = new ShardedBlobStore(tmpDir);
    const fieldCipher = createFieldCipher(config.dbEncryptionKey);
    const app = createApp({ config, dbCtx, blobStore, fieldCipher });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    ownerUuid = generateUuid();
    const huKey = generateClawKey();
    const keyHash = await sha256Hex(huKey);

    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uuid: ownerUuid, username: 'shellowner', keyHash }),
    });
    assert.equal(reg.status, 201);

    const tok = await fetch(`${baseUrl}/api/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyHash }),
    });
    assert.equal(tok.status, 200);
    humanToken = (await tok.json()).data.token as string;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    dbCtx.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('persists displayName & PNG avatar encrypted at rest via MetadataGuard and hydrates on /me', async () => {
    const headers = { Authorization: `Bearer ${humanToken}`, 'Content-Type': 'application/json' };

    const patchRes = await fetch(`${baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ displayName: 'Captain Hermit', avatarData: TINY_PNG_DATA_URL }),
    });
    assert.equal(patchRes.status, 200);
    const patchBody = (await patchRes.json()).data;
    assert.equal(patchBody.displayName, 'Captain Hermit');
    assert.equal(patchBody.avatarData, TINY_PNG_DATA_URL);

    // Raw SQLite row must be Layer-2 encrypted
    const rawRow = dbCtx.db
      .prepare('SELECT display_name, avatar_data FROM users WHERE uuid = ?')
      .get(ownerUuid) as { display_name: string; avatar_data: string };
    assert.equal(isMetaEncrypted(rawRow.display_name), true);
    assert.equal(isMetaEncrypted(rawRow.avatar_data), true);

    // /api/auth/me decrypts cleanly
    const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers });
    assert.equal(meRes.status, 200);
    const me = (await meRes.json()).data;
    assert.equal(me.displayName, 'Captain Hermit');
    assert.equal(me.avatarData, TINY_PNG_DATA_URL);
  });

  it('rejects SVG data URLs (stored XSS guard) and blocks lb- LobsterKeys from editing profile', async () => {
    const humanHeaders = { Authorization: `Bearer ${humanToken}`, 'Content-Type': 'application/json' };

    const svgRes = await fetch(`${baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: humanHeaders,
      body: JSON.stringify({ avatarData: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+' }),
    });
    assert.equal(svgRes.status, 400);

    // Mint an lb- key and confirm it receives 403 on PATCH /api/auth/profile
    const mintRes = await fetch(`${baseUrl}/api/agent-keys`, {
      method: 'POST',
      headers: humanHeaders,
      body: JSON.stringify({
        name: 'ProfileProbeBot',
        permissions: { canRead: true, canWrite: true, canEdit: true, canDelete: false },
      }),
    });
    assert.equal(mintRes.status, 201);
    const lbKey = (await mintRes.json()).data.plaintextKey as string;

    const lbTok = await fetch(`${baseUrl}/api/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyHash: await sha256Hex(lbKey) }),
    });
    const agentToken = (await lbTok.json()).data.token as string;

    const agentPatch = await fetch(`${baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${agentToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Hijacked' }),
    });
    assert.equal(agentPatch.status, 403);
  });
});
