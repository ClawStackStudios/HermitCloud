/**
 * Smoke Tests for Notifications Backend (`0006` + `HC-META` + API + Producers)
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { generateClawKey, generateUuid, sha256Hex } from '../src/lib/crypto/keyGen.js';
import { createApp } from '../src/server/app.js';
import { loadRuntimeConfig } from '../src/server/config/storageConfig.js';
import { type DatabaseContext, openDatabases } from '../src/server/database/connection.js';
import { ShardedBlobStore } from '../src/server/storage/blobStore.js';
import { createFieldCipher, isMetaEncrypted } from '../src/server/utils/fieldEncryption.js';
import { sweepExpiredTrash } from '../src/server/utils/trashSweep.js';

describe('Notifications Backend Smoke Slice (#6)', () => {
  const adminToken = crypto.randomBytes(24).toString('hex');
  let tmpDir: string;
  let dbCtx: DatabaseContext;
  let blobStore: ShardedBlobStore;
  let fieldCipher: ReturnType<typeof createFieldCipher>;
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let user1Uuid = '';
  let user1KeyHash = '';
  let user1Token = '';
  let user2Token = '';

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-notif-smoke-'));
    const config = loadRuntimeConfig({
      NODE_ENV: 'test',
      DATA_DIR: tmpDir,
      DB_ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64'),
      ADMIN_TOKEN: adminToken,
      DISABLE_SIGNUPS: 'false',
    });
    dbCtx = openDatabases(config.dataDir);
    blobStore = new ShardedBlobStore(config.dataDir);
    fieldCipher = createFieldCipher(config.dbEncryptionKey);
    const app = createApp({ config, dbCtx, blobStore, fieldCipher });
    const srv = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => srv.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    closeServer = () => new Promise<void>((resolve, reject) => srv.close((e) => (e ? reject(e) : resolve())));

    const registerAndLogin = async (username: string) => {
      const uuid = generateUuid();
      const keyHash = await sha256Hex(generateClawKey());
      const reg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uuid, username, keyHash }),
      });
      assert.equal(reg.status, 201);
      const tok = await fetch(`${baseUrl}/api/auth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyHash }),
      });
      assert.equal(tok.status, 200);
      return { uuid, keyHash, token: (await tok.json()).data.token as string };
    };

    const u1 = await registerAndLogin('notif_owner_one');
    user1Uuid = u1.uuid;
    user1KeyHash = u1.keyHash;
    user1Token = u1.token;
    user2Token = (await registerAndLogin('notif_owner_two')).token;
  });

  after(async () => {
    await closeServer();
    dbCtx.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('coalesces NEW_SESSION_LOGIN, seals HC-META at rest, enforces dedupe_key & 404 isolation', async () => {
    // Second login within 24h unread window should coalesce
    const tok2 = await fetch(`${baseUrl}/api/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyHash: user1KeyHash }),
    });
    assert.equal(tok2.status, 200);

    const auth1 = { Authorization: `Bearer ${user1Token}`, 'Content-Type': 'application/json' };
    const auth2 = { Authorization: `Bearer ${user2Token}`, 'Content-Type': 'application/json' };

    const list1 = (await (await fetch(`${baseUrl}/api/notifications`, { headers: auth1 })).json()).data;
    assert.equal(list1.items.length, 1);
    assert.equal(list1.unreadCount, 1);
    assert.equal(list1.items[0].kind, 'NEW_SESSION_LOGIN');
    assert.equal('dedupeKey' in list1.items[0], false);

    // Raw SQLite row must be HC-META encrypted
    const rawRow = dbCtx.db
      .prepare('SELECT title, message, metadata_json FROM notifications WHERE id = ?')
      .get(list1.items[0].id) as { title: string; message: string; metadata_json: string };
    assert.equal(isMetaEncrypted(rawRow.title), true);
    assert.equal(isMetaEncrypted(rawRow.message), true);
    assert.equal(isMetaEncrypted(rawRow.metadata_json), true);

    // Real HTTP share view exercises UPDATE ... RETURNING view_count (milestone 1 emitted once, view 2 silent)
    const shareId = generateUuid();
    const shareToken = `shr_${'B'.repeat(32)}`;
    const nowIso = new Date().toISOString();
    dbCtx.db
      .prepare(
        `INSERT INTO share_links (id, token, owner_uuid, kind, target_id, title_public, include_exif, view_count, created_at)
         VALUES (?, ?, ?, 'asset', ?, 'Trip', 0, 0, ?)`,
      )
      .run(shareId, shareToken, user1Uuid, generateUuid(), nowIso);
    assert.equal((await fetch(`${baseUrl}/api/public/shares/${shareToken}`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/public/shares/${shareToken}`)).status, 200);

    // Cross-tenant read/delete returns 404
    const targetId = list1.items[0].id as string;
    assert.equal((await fetch(`${baseUrl}/api/notifications/${targetId}/read`, { method: 'POST', headers: auth2 })).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/notifications/${targetId}`, { method: 'DELETE', headers: auth2 })).status, 404);

    // Mark login read, test unreadOnly filter, quota 404 + update + no-op, and 60d trash sweep notification
    assert.equal((await fetch(`${baseUrl}/api/notifications/${targetId}/read`, { method: 'POST', headers: auth1 })).status, 200);
    const adminAuth = await fetch(`${baseUrl}/api/admin/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: adminToken }),
    });
    const cookie = (adminAuth.headers.get('set-cookie') ?? '').split(';')[0];
    const adminHeaders = { Cookie: cookie, 'Content-Type': 'application/json' };
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/users/${generateUuid()}/quota`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ quotaBytes: 1024 * 1024 * 1024 }),
      })).status,
      404,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/users/${user1Uuid}/quota`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ quotaBytes: 1024 * 1024 * 1024 }),
      })).status,
      200,
    );
    // Repeat identical quotaBytes -> must NOT emit duplicate QUOTA_UPDATED
    assert.equal(
      (await fetch(`${baseUrl}/api/admin/users/${user1Uuid}/quota`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ quotaBytes: 1024 * 1024 * 1024 }),
      })).status,
      200,
    );

    // Expired trashed asset triggers HC-META TRASH_AUTO_PURGED
    const expiredAssetId = generateUuid();
    dbCtx.db
      .prepare(
        `INSERT INTO assets (
          id, owner_uuid, dedup_hmac, media_kind, width, height, duration_ms, size_bytes,
          captured_at_ms, captured_year, captured_month, captured_day,
          orig_blob_id, thumb_blob_id, wrapped_fek, private_exif,
          file_name, mime_type, camera_label, tags, is_favorite, trashed_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'image', 100, 100, 0, 500, 1000, 2025, 1, 1, ?, ?, 'wfek', 'pexif', 'old.jpg', 'image/jpeg', '', '[]', 0, ?, ?, ?)`,
      )
      .run(expiredAssetId, user1Uuid, 'e'.repeat(64), generateUuid(), generateUuid(), '2020-01-01T00:00:00.000Z', nowIso, nowIso);
    const sweepRes = sweepExpiredTrash(dbCtx, blobStore, Date.now(), fieldCipher);
    assert.equal(sweepRes.purgedCount, 1);

    const unreadOnlyList = (await (await fetch(`${baseUrl}/api/notifications?unreadOnly=true`, { headers: auth1 })).json()).data;
    assert.equal(unreadOnlyList.unreadCount, 3); // share milestone + QUOTA_UPDATED + TRASH_AUTO_PURGED
    assert.equal(unreadOnlyList.items.length, 3);

    const readAll = (await (await fetch(`${baseUrl}/api/notifications/read-all`, { method: 'POST', headers: auth1 })).json()).data;
    assert.equal(readAll.markedCount, 3);

    assert.equal((await fetch(`${baseUrl}/api/notifications/${targetId}`, { method: 'DELETE', headers: auth1 })).status, 200);
    const cleared = (await (await fetch(`${baseUrl}/api/notifications`, { method: 'DELETE', headers: auth1 })).json()).data;
    assert.equal(cleared.deletedCount, 3);
  });
});
