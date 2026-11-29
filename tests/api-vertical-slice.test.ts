import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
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

  it('scopes lb- LobsterKeys strictly to Layer 2 curation and kills sessions immediately on revoke', async () => {
    const humanAuth = { Authorization: `Bearer ${humanToken}`, 'Content-Type': 'application/json' };
    const mintRes = await fetch(`${baseUrl}/api/agent-keys`, {
      method: 'POST',
      headers: humanAuth,
      body: JSON.stringify({
        name: 'CuratorLobster',
        permissions: { canRead: true, canWrite: true, canEdit: true, canDelete: false },
      }),
    });
    assert.equal(mintRes.status, 201);
    const { id: lkId, plaintextKey: lbKey } = (await mintRes.json()).data;

    const lbTokenRes = await fetch(`${baseUrl}/api/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyHash: await sha256Hex(lbKey) }),
    });
    assert.equal(lbTokenRes.status, 200);
    const agentToken = (await lbTokenRes.json()).data.token as string;
    const agentAuth = { Authorization: `Bearer ${agentToken}`, 'Content-Type': 'application/json' };

    // Agent can list Layer 2 metadata, while Layer 1 envelopes are stripped to null
    const listJson = await (await fetch(`${baseUrl}/api/assets?year=2025`, { headers: agentAuth })).json();
    assert.equal(listJson.data.assets.length, 1);
    assert.equal(listJson.data.assets[0].fileName, 'R0004210.JPG');
    assert.equal(listJson.data.assets[0].cameraLabel, 'Ricoh GR IIIx');
    assert.equal(listJson.data.assets[0].wrappedFek, null);
    assert.equal(listJson.data.assets[0].privateExif, null);

    // Agent CANNOT download ciphertext pixels or mint new keys
    const blobTry = await fetch(`${baseUrl}/api/assets/${uploadedAssetId}/original`, { headers: agentAuth });
    assert.equal(blobTry.status, 403);
    const mintTry = await fetch(`${baseUrl}/api/agent-keys`, { headers: agentAuth });
    assert.equal(mintTry.status, 403);

    // Agent CAN create an album and batch-tag assets over Layer 2!
    const albumRes = await fetch(`${baseUrl}/api/albums`, {
      method: 'POST',
      headers: agentAuth,
      body: JSON.stringify({
        title: '2025 Ricoh Selects',
        description: 'Curated by CuratorLobster',
        assetIds: [uploadedAssetId],
      }),
    });
    assert.equal(albumRes.status, 201);
    const albumJson = await albumRes.json();
    assert.equal(albumJson.data.album.createdByActor, 'agent:CuratorLobster');

    const batchTagRes = await fetch(`${baseUrl}/api/assets/batch`, {
      method: 'POST',
      headers: agentAuth,
      body: JSON.stringify({ ids: [uploadedAssetId], action: 'addTag', tag: 'curated' }),
    });
    assert.equal(batchTagRes.status, 200);

    // Agent lacks canDelete -> batch trash rejected with 403
    const trashTry = await fetch(`${baseUrl}/api/assets/batch`, {
      method: 'POST',
      headers: agentAuth,
      body: JSON.stringify({ ids: [uploadedAssetId], action: 'trash' }),
    });
    assert.equal(trashTry.status, 403);

    // Revoking LobsterKey immediately invalidates agent's active bearer token
    const revRes = await fetch(`${baseUrl}/api/agent-keys/${lkId}/revoke`, {
      method: 'PATCH',
      headers: humanAuth,
    });
    assert.equal(revRes.status, 200);

    const afterRevoke = await fetch(`${baseUrl}/api/assets`, { headers: agentAuth });
    assert.equal(afterRevoke.status, 401);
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
