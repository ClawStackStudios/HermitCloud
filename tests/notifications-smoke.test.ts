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
import { emitShareViewMilestone } from '../src/server/utils/notificationService.js';

describe('Notifications Backend Smoke Slice (#6)', () => {
  const adminToken = crypto.randomBytes(24).toString('hex');
  let tmpDir: string;
  let dbCtx: DatabaseContext;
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
    fieldCipher = createFieldCipher(config.dbEncryptionKey);
    const app = createApp({ config, dbCtx, blobStore: new ShardedBlobStore(config.dataDir), fieldCipher });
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

    // Duplicate share milestone suppressed by dedupe_key
    assert.equal(emitShareViewMilestone(dbCtx, fieldCipher, { ownerUuid: user1Uuid, shareId: 's1', titlePublic: 'Trip', viewCount: 1 }), true);
    assert.equal(emitShareViewMilestone(dbCtx, fieldCipher, { ownerUuid: user1Uuid, shareId: 's1', titlePublic: 'Trip', viewCount: 1 }), false);

    // Cross-tenant read/delete returns 404
    const targetId = list1.items[0].id as string;
    assert.equal((await fetch(`${baseUrl}/api/notifications/${targetId}/read`, { method: 'POST', headers: auth2 })).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/notifications/${targetId}`, { method: 'DELETE', headers: auth2 })).status, 404);

    // Mark read, read-all, quota update producer, delete & clear-all
    assert.equal((await fetch(`${baseUrl}/api/notifications/${targetId}/read`, { method: 'POST', headers: auth1 })).status, 200);
    const adminAuth = await fetch(`${baseUrl}/api/admin/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: adminToken }),
    });
    const cookie = (adminAuth.headers.get('set-cookie') ?? '').split(';')[0];
    const quotaRes = await fetch(`${baseUrl}/api/admin/users/${user1Uuid}/quota`, {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ quotaBytes: 1024 * 1024 * 1024 }),
    });
    assert.equal(quotaRes.status, 200);

    const unreadData = (await (await fetch(`${baseUrl}/api/notifications/unread-count`, { headers: auth1 })).json()).data;
    assert.equal(unreadData.unreadCount, 2); // share milestone + QUOTA_UPDATED

    const readAll = (await (await fetch(`${baseUrl}/api/notifications/read-all`, { method: 'POST', headers: auth1 })).json()).data;
    assert.equal(readAll.markedCount, 2);

    assert.equal((await fetch(`${baseUrl}/api/notifications/${targetId}`, { method: 'DELETE', headers: auth1 })).status, 200);
    const cleared = (await (await fetch(`${baseUrl}/api/notifications`, { method: 'DELETE', headers: auth1 })).json()).data;
    assert.equal(cleared.deletedCount, 2);
  });
});
