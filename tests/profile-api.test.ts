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
import { sweepExpiredTrash } from '../src/server/utils/trashSweep.js';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('Owner Profile Persistence & OWASP Boundaries', () => {
  let tmpDir: string;
  let dbCtx: DatabaseContext;
  let blobStore: ShardedBlobStore;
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
    blobStore = new ShardedBlobStore(tmpDir);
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

  it('persists trashRetentionDays (30/60/90), rejects invalid values, and sweeps only expired trashed assets', async () => {
    const me0 = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${humanToken}` },
    });
    assert.equal(me0.status, 200);
    assert.equal((await me0.json()).data.trashRetentionDays, 30);

    // Invalid retention period rejected with 400
    const badRes = await fetch(`${baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${humanToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashRetentionDays: 45 }),
    });
    assert.equal(badRes.status, 400);

    // Update to 60 days
    const patch60 = await fetch(`${baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${humanToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashRetentionDays: 60 }),
    });
    assert.equal(patch60.status, 200);
    assert.equal((await patch60.json()).data.trashRetentionDays, 60);

    // Seed 3 assets: 1 expired in trash (65 days ago), 1 within 60d window (40 days ago), 1 active library asset
    const nowMs = Date.now();
    const DAY = 24 * 60 * 60 * 1000;
    const expiredId = generateUuid();
    const freshTrashId = generateUuid();
    const activeId = generateUuid();
    const expOrig = generateUuid();
    const expThumb = generateUuid();
    const freshOrig = generateUuid();
    const freshThumb = generateUuid();
    const actOrig = generateUuid();
    const actThumb = generateUuid();

    const blobFilePath = (tier: 'originals' | 'thumbs', id: string) => {
      const hex = id.replace(/-/g, '');
      return path.join(tmpDir, 'blobs', tier, hex.slice(0, 2), hex.slice(2, 4), `${id}.enc`);
    };

    for (const [tier, id] of [
      ['originals', expOrig],
      ['thumbs', expThumb],
      ['originals', freshOrig],
      ['thumbs', freshThumb],
      ['originals', actOrig],
      ['thumbs', actThumb],
    ] as const) {
      const p = blobFilePath(tier, id);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, Buffer.from('enc'));
    }

    const insert = dbCtx.db.prepare(
      `INSERT INTO assets (
        id, owner_uuid, dedup_hmac, media_kind, width, height, duration_ms, size_bytes,
        captured_at_ms, captured_year, captured_month, captured_day,
        orig_blob_id, thumb_blob_id, wrapped_fek, private_exif,
        file_name, mime_type, camera_label, tags, is_favorite,
        archived_at, trashed_at, created_at, updated_at
      ) VALUES (
        ?, ?, ?, 'image', 100, 100, 0, 123,
        ?, 2026, 1, 1,
        ?, ?, 'wrapped_fek_placeholder_0123456789', 'private_exif_placeholder_0123456789',
        'photo.jpg', 'image/jpeg', '', '[]', 0,
        NULL, ?, ?, ?
      )`,
    );
    const createdIso = new Date(nowMs - 70 * DAY).toISOString();
    insert.run(expiredId, ownerUuid, '1'.repeat(64), nowMs, expOrig, expThumb, new Date(nowMs - 65 * DAY).toISOString(), createdIso, createdIso);
    insert.run(freshTrashId, ownerUuid, '2'.repeat(64), nowMs, freshOrig, freshThumb, new Date(nowMs - 40 * DAY).toISOString(), createdIso, createdIso);
    insert.run(activeId, ownerUuid, '3'.repeat(64), nowMs, actOrig, actThumb, null, createdIso, createdIso);

    const sweep = sweepExpiredTrash(dbCtx, blobStore, nowMs);
    assert.equal(sweep.purgedCount, 1);
    assert.equal(sweep.ownersAffected, 1);

    // Expired row & blobs removed
    assert.equal(dbCtx.db.prepare('SELECT id FROM assets WHERE id = ?').get(expiredId), undefined);
    assert.equal(fs.existsSync(blobFilePath('originals', expOrig)), false);
    assert.equal(fs.existsSync(blobFilePath('thumbs', expThumb)), false);

    // Fresh trashed item & active item preserved
    assert.ok(dbCtx.db.prepare('SELECT id FROM assets WHERE id = ?').get(freshTrashId));
    assert.equal(fs.existsSync(blobFilePath('originals', freshOrig)), true);
    assert.ok(dbCtx.db.prepare('SELECT id FROM assets WHERE id = ?').get(activeId));
    assert.equal(fs.existsSync(blobFilePath('originals', actOrig)), true);
  });
});
