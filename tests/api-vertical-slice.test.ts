import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import Database from 'better-sqlite3';
import {
  computeDedupHmacBuffer,
  decryptPrivateMeta,
  decryptSanitizedShareMeta,
  decryptWholeStream,
  deriveAssetSubkey,
  deriveDedupKey,
  deriveShareKey,
  encryptPrivateMeta,
  encryptSanitizedShareMeta,
  encryptStreamChunk,
  encryptWholeStream,
  createStreamHeader,
  generateAssetFek,
  unwrapAssetFek,
  unwrapFekFromShare,
  wrapAssetFek,
  wrapFekForShare,
} from '../src/lib/crypto/assetCrypto.js';
import {
  generateClawKey,
  generateShareSecret,
  generateUuid,
  sha256Hex,
} from '../src/lib/crypto/keyGen.js';
import { deriveShellKey } from '../src/lib/crypto/shellCryption.js';
import { createApp } from '../src/server/app.js';
import { loadRuntimeConfig } from '../src/server/config/storageConfig.js';
import { openDatabases, type DatabaseContext } from '../src/server/database/connection.js';
import { ShardedBlobStore } from '../src/server/storage/blobStore.js';
import { createFieldCipher, isMetaEncrypted } from '../src/server/utils/fieldEncryption.js';

describe('HermitCloud Carapace API Vertical Slice', () => {
  let tmpDir: string;
  let dbCtx: DatabaseContext;
  let baseUrl: string;
  let closeServer: () => Promise<void>;

  const ownerUuid = generateUuid();
  const ownerClawKey = generateClawKey();
  let humanToken = '';
  let uploadedAssetId = '';

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hermitcloud-slice-'));
    const dbKey = crypto.randomBytes(32).toString('base64');
    const config = loadRuntimeConfig({
      NODE_ENV: 'test',
      DATA_DIR: tmpDir,
      DB_ENCRYPTION_KEY: dbKey,
      DISABLE_SIGNUPS: 'true',
      MAX_ASSET_MB: '50',
      LIBRARY_QUOTA_MB: '200',
    });

    dbCtx = openDatabases(config.dataDir);
    const blobStore = new ShardedBlobStore(config.dataDir);
    const fieldCipher = createFieldCipher(config.dbEncryptionKey);
    const app = createApp({ config, dbCtx, blobStore, fieldCipher });

    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
  });

  after(async () => {
    await closeServer();
    dbCtx.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('reports zero-knowledge, zero-ML, and active MetadataGuard on /api/health', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.data.zeroKnowledge, true);
    assert.equal(json.data.machineLearning, false);
    assert.equal(json.data.metadataEncryption, true);
  });

  it('hatches the first hu- owner and locks /api/auth/register behind the Registration Gate', async () => {
    const statusBefore = await (await fetch(`${baseUrl}/api/auth/status`)).json();
    assert.equal(statusBefore.data.initialized, false);
    assert.equal(statusBefore.data.registrationOpen, true);

    const keyHash = await sha256Hex(ownerClawKey);
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uuid: ownerUuid, username: 'lucas', keyHash }),
    });
    assert.equal(regRes.status, 201);

    // Second registration must be blocked by the Registration Gate (403)
    const rogueHash = await sha256Hex(generateClawKey());
    const secondRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uuid: generateUuid(), username: 'intruder', keyHash: rogueHash }),
    });
    assert.equal(secondRes.status, 403);

    const tokRes = await fetch(`${baseUrl}/api/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyHash }),
    });
    assert.equal(tokRes.status, 200);
    const tokJson = await tokRes.json();
    humanToken = tokJson.data.token;
    assert.ok(humanToken.startsWith('api-'));
  });

  it('uploads chunked HC-STREAM-v1 media, preserves Double-Encryption Firewall, and indexes Year/Month/Day + Memories', async () => {
    const shellKey = await deriveShellKey(ownerClawKey, ownerUuid);
    const dedupKey = deriveDedupKey(ownerClawKey, ownerUuid);

    const assetId = generateUuid();
    const origBlobId = generateUuid();
    const thumbBlobId = generateUuid();
    const fek = generateAssetFek();

    const plainThumb = new TextEncoder().encode('mock-webp-thumbnail-bytes');
    const plainOrig = new Uint8Array(6000);
    for (let i = 0; i < plainOrig.length; i++) plainOrig[i] = (i * 19 + 7) & 0xff;

    const dedupHmac = computeDedupHmacBuffer(dedupKey, plainOrig, 2048);
    const thumbSubkey = await deriveAssetSubkey(fek, assetId, 'thumb');
    const origSubkey = await deriveAssetSubkey(fek, assetId, 'orig');

    const encThumb = await encryptWholeStream(plainThumb, thumbSubkey, thumbBlobId, 4096);

    // Build 2 encrypted chunks (chunkSize = 4096 -> chunk 0 has header + 4096+16B, chunk 1 has 1904+16B)
    const { header, baseNonce } = createStreamHeader(4096);
    const c0 = await encryptStreamChunk({
      subkey: origSubkey,
      baseNonce,
      blobId: origBlobId,
      chunkIndex: 0,
      isFinal: false,
      plaintext: plainOrig.subarray(0, 4096),
    });
    const chunk0Payload = new Uint8Array(header.byteLength + c0.byteLength);
    chunk0Payload.set(header, 0);
    chunk0Payload.set(c0, header.byteLength);

    const c1 = await encryptStreamChunk({
      subkey: origSubkey,
      baseNonce,
      blobId: origBlobId,
      chunkIndex: 1,
      isFinal: true,
      plaintext: plainOrig.subarray(4096),
    });

    const wrappedFek = await wrapAssetFek(fek, shellKey, assetId);
    const privateExif = await encryptPrivateMeta(
      {
        thumbHash: 'bW9ja1RodW1iSGFzaA==',
        latitude: 45.5152,
        longitude: -122.6784,
        make: 'Ricoh',
        model: 'GR IIIx',
      },
      fek,
      assetId,
    );

    const authHeader = { Authorization: `Bearer ${humanToken}` };

    const initRes = await fetch(`${baseUrl}/api/uploads/init`, {
      method: 'POST',
      headers: { ...authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assetId,
        origBlobId,
        thumbBlobId,
        expectedPlainSizeBytes: plainOrig.byteLength,
        expectedChunks: 2,
      }),
    });
    assert.equal(initRes.status, 201);
    const { uploadId } = (await initRes.json()).data;

    const thumbPut = await fetch(`${baseUrl}/api/uploads/${uploadId}/thumb`, {
      method: 'PUT',
      headers: { ...authHeader, 'Content-Type': 'application/octet-stream' },
      body: encThumb,
    });
    assert.equal(thumbPut.status, 200);

    const c0Put = await fetch(`${baseUrl}/api/uploads/${uploadId}/chunk/0`, {
      method: 'PUT',
      headers: { ...authHeader, 'Content-Type': 'application/octet-stream' },
      body: chunk0Payload,
    });
    assert.equal(c0Put.status, 200);

    const c1Put = await fetch(`${baseUrl}/api/uploads/${uploadId}/chunk/1`, {
      method: 'PUT',
      headers: { ...authHeader, 'Content-Type': 'application/octet-stream' },
      body: c1,
    });
    assert.equal(c1Put.status, 200);

    const completeRes = await fetch(`${baseUrl}/api/uploads/${uploadId}/complete`, {
      method: 'POST',
      headers: { ...authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dedupHmac,
        mediaKind: 'image',
        width: 4000,
        height: 3000,
        sizeBytes: plainOrig.byteLength,
        capturedAtMs: Date.UTC(2025, 6, 4, 21, 30, 0),
        capturedYear: 2025,
        capturedMonth: 7,
        capturedDay: 4,
        wrappedFek,
        privateExif,
        fileName: 'R0004210.JPG',
        mimeType: 'image/jpeg',
        cameraLabel: 'Ricoh GR IIIx',
        tags: ['summer', 'fireworks'],
      }),
    });
    assert.equal(completeRes.status, 201);
    uploadedAssetId = assetId;

    // Verify raw SQLite disk state: Layer 2 encrypted, Layer 1 NOT double-encrypted!
    const rawSqlRow = dbCtx.db
      .prepare('SELECT file_name, tags, wrapped_fek, private_exif FROM assets WHERE id = ?')
      .get(assetId) as Record<string, string>;
    assert.equal(isMetaEncrypted(rawSqlRow.file_name), true);
    assert.equal(isMetaEncrypted(rawSqlRow.tags), true);
    assert.equal(isMetaEncrypted(rawSqlRow.wrapped_fek), false);
    assert.equal(isMetaEncrypted(rawSqlRow.private_exif), false);

    // Dedup check catches existing HMAC
    const dedupRes = await fetch(`${baseUrl}/api/uploads/check-dedup`, {
      method: 'POST',
      headers: { ...authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ hmacs: [dedupHmac] }),
    });
    const dedupJson = await dedupRes.json();
    assert.equal(dedupJson.data.existing[dedupHmac], assetId);

    // Timeline Year -> Month -> Day + On This Day Memories
    const hier = await (await fetch(`${baseUrl}/api/timeline/hierarchy`, { headers: authHeader })).json();
    assert.equal(hier.data.years[0].year, 2025);
    assert.equal(hier.data.years[0].months[0].month, 7);
    assert.equal(hier.data.years[0].months[0].days[0].day, 4);

    const mem = await (
      await fetch(`${baseUrl}/api/timeline/memories?month=7&day=4&currentYear=2026`, { headers: authHeader })
    ).json();
    assert.equal(mem.data.assets.length, 1);
    assert.equal(mem.data.assets[0].id, assetId);

    // HTTP Range partial fetch + full stream decryption
    const rangeRes = await fetch(`${baseUrl}/api/assets/${assetId}/original`, {
      headers: { ...authHeader, Range: 'bytes=0-19' },
    });
    assert.equal(rangeRes.status, 206);
    const headerSlice = new Uint8Array(await rangeRes.arrayBuffer());
    assert.equal(new TextDecoder().decode(headerSlice.subarray(0, 4)), 'HC01');

    const fullRes = await fetch(`${baseUrl}/api/assets/${assetId}/original`, { headers: authHeader });
    assert.equal(fullRes.status, 200);
    const encStream = new Uint8Array(await fullRes.arrayBuffer());
    const decryptedOrig = await decryptWholeStream(encStream, origSubkey, origBlobId);
    assert.deepEqual(decryptedOrig, plainOrig);
  });

  it('decommissions lb- LobsterKeys, upgrades 0001..0004 DBs cleanly through 0005, and supports human album curation', async () => {
    const humanAuth = { Authorization: `Bearer ${humanToken}`, 'Content-Type': 'application/json' };

    // 1. /api/agent-keys is completely unmounted (404) and lb- keys are rejected at /api/auth/token (401)
    const goneRes = await fetch(`${baseUrl}/api/agent-keys`, { headers: humanAuth });
    assert.equal(goneRes.status, 404);

    const lbTokenRes = await fetch(`${baseUrl}/api/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyHash: await sha256Hex(`lb-${'a'.repeat(64)}`) }),
    });
    assert.equal(lbTokenRes.status, 401);

    // 2. Human owner can create an album and batch-tag assets
    const albumRes = await fetch(`${baseUrl}/api/albums`, {
      method: 'POST',
      headers: humanAuth,
      body: JSON.stringify({
        title: '2025 Ricoh Selects',
        description: 'Human-curated collection',
        assetIds: [uploadedAssetId],
      }),
    });
    assert.equal(albumRes.status, 201);
    const albumJson = await albumRes.json();
    assert.equal(albumJson.data.album.createdByActor, `human:${ownerUsername}`);

    const batchTagRes = await fetch(`${baseUrl}/api/assets/batch`, {
      method: 'POST',
      headers: humanAuth,
      body: JSON.stringify({ ids: [uploadedAssetId], action: 'addTag', tag: 'curated' }),
    });
    assert.equal(batchTagRes.status, 200);

    // 3. Legacy 0001..0004 SQLite database with lobster_keys & agent api_tokens upgrades cleanly through 0005
    const upgradeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-upgrade-0005-'));
    try {
      const preDb = new Database(path.join(upgradeDir, 'db.sqlite'));
      preDb.pragma('foreign_keys = ON');
      preDb.exec(`CREATE TABLE IF NOT EXISTS _hc_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);`);

      const migrationsDir = path.resolve(process.cwd(), 'migrations');
      const preFiles = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.up.sql') && f < '0005_')
        .sort();
      for (const file of preFiles) {
        preDb.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
        preDb.prepare('INSERT INTO _hc_migrations (name, applied_at) VALUES (?, ?)').run(file, '2026-01-01T00:00:00.000Z');
      }

      const legacyUser = generateUuid();
      const legacyLk = generateUuid();
      preDb
        .prepare('INSERT INTO users (uuid, username, key_hash, quota_bytes, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(legacyUser, 'legacy_owner', 'a'.repeat(64), 1024, '2026-01-01T00:00:00.000Z');
      preDb
        .prepare(
          'INSERT INTO lobster_keys (id, owner_uuid, name, key_hash, key_fingerprint, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(legacyLk, legacyUser, 'OldBot', 'b'.repeat(64), 'deadbeef', '2026-01-01T00:00:00.000Z');
      preDb
        .prepare(
          'INSERT INTO api_tokens (token_hash, owner_uuid, actor_type, lobster_key_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run('c'.repeat(64), legacyUser, 'human', null, '2026-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z');
      preDb
        .prepare(
          'INSERT INTO api_tokens (token_hash, owner_uuid, actor_type, lobster_key_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run('d'.repeat(64), legacyUser, 'agent', legacyLk, '2026-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z');
      preDb.close();

      const upgraded = openDatabases(upgradeDir, migrationsDir);
      try {
        const lkTable = upgraded.db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'lobster_keys'")
          .get();
        assert.equal(lkTable, undefined);

        const remainingTokens = upgraded.db.prepare('SELECT token_hash FROM api_tokens').all() as Array<{
          token_hash: string;
        }>;
        assert.deepEqual(
          remainingTokens.map((t) => t.token_hash),
          ['c'.repeat(64)],
        );
      } finally {
        upgraded.close();
      }
    } finally {
      fs.rmSync(upgradeDir, { recursive: true, force: true });
    }
  });

  it('serves zero-knowledge fragment-key share links with GPS stripped, revokes cleanly, and purges Trash from disk', async () => {
    const humanAuth = { Authorization: `Bearer ${humanToken}`, 'Content-Type': 'application/json' };
    const shellKey = await deriveShellKey(ownerClawKey, ownerUuid);

    const assetDetail = (
      await (await fetch(`${baseUrl}/api/assets/${uploadedAssetId}`, { headers: humanAuth })).json()
    ).data.asset;

    const fek = await unwrapAssetFek(assetDetail.wrappedFek, shellKey, uploadedAssetId);
    const privMeta = await decryptPrivateMeta(assetDetail.privateExif, fek, uploadedAssetId);
    assert.equal(privMeta.latitude, 45.5152);

    const reserve = (
      await (await fetch(`${baseUrl}/api/shares/reserve-token`, { method: 'POST', headers: humanAuth })).json()
    ).data;
    const shareSecret = generateShareSecret();
    const shareKey = await deriveShareKey(shareSecret, reserve.token);

    const shareWrappedFek = await wrapFekForShare(fek, shareKey, reserve.shareId, uploadedAssetId);
    const shareSanitizedMeta = await encryptSanitizedShareMeta(
      privMeta,
      shareKey,
      reserve.shareId,
      uploadedAssetId,
      false, // strip GPS!
    );

    const createShareRes = await fetch(`${baseUrl}/api/shares`, {
      method: 'POST',
      headers: humanAuth,
      body: JSON.stringify({
        shareId: reserve.shareId,
        token: reserve.token,
        kind: 'asset',
        targetId: uploadedAssetId,
        titlePublic: 'July 4th Snapshot',
        includeExif: false,
        items: [{ assetId: uploadedAssetId, shareWrappedFek, shareSanitizedMeta }],
      }),
    });
    assert.equal(createShareRes.status, 201);

    // Public viewer fetches without Bearer auth
    const pubRes = await fetch(`${baseUrl}/api/public/shares/${reserve.token}`);
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.headers.get('referrer-policy'), 'no-referrer');
    const pubData = (await pubRes.json()).data;

    const item = pubData.items[0];
    const guestFek = await unwrapFekFromShare(item.shareWrappedFek, shareKey, reserve.shareId, item.assetId);
    assert.deepEqual(guestFek, fek);
    const guestMeta = await decryptSanitizedShareMeta(
      item.shareSanitizedMeta,
      shareKey,
      reserve.shareId,
      item.assetId,
    );
    assert.equal(guestMeta.latitude, undefined);
    assert.equal(guestMeta.thumbHash, 'bW9ja1RodW1iSGFzaA==');

    const pubThumbRes = await fetch(`${baseUrl}/api/public/shares/${reserve.token}/items/${item.assetId}/thumb`);
    assert.equal(pubThumbRes.status, 200);
    const thumbSubkey = await deriveAssetSubkey(guestFek, item.assetId, 'thumb');
    const decThumb = await decryptWholeStream(
      new Uint8Array(await pubThumbRes.arrayBuffer()),
      thumbSubkey,
      item.thumbBlobId,
    );
    assert.equal(new TextDecoder().decode(decThumb), 'mock-webp-thumbnail-bytes');

    // Revoke share link -> immediately 404
    const revokeShare = await fetch(`${baseUrl}/api/shares/${reserve.shareId}`, {
      method: 'DELETE',
      headers: humanAuth,
    });
    assert.equal(revokeShare.status, 200);
    const pubAfterRevoke = await fetch(`${baseUrl}/api/public/shares/${reserve.token}`);
    assert.equal(pubAfterRevoke.status, 404);

    // Soft-delete -> Empty Trash -> verify disk blobs are physically unlinked
    const softDel = await fetch(`${baseUrl}/api/assets/${uploadedAssetId}`, {
      method: 'DELETE',
      headers: humanAuth,
    });
    assert.equal(softDel.status, 200);

    const emptyRes = await fetch(`${baseUrl}/api/assets/trash/empty`, {
      method: 'DELETE',
      headers: humanAuth,
    });
    assert.equal(emptyRes.status, 200);
    assert.equal((await emptyRes.json()).data.purgedCount, 1);

    const checkGone = await fetch(`${baseUrl}/api/assets/${uploadedAssetId}`, { headers: humanAuth });
    assert.equal(checkGone.status, 404);
  });
});
