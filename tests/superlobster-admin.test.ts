/**
 * SuperLobster Control-Plane & Multi-User Onboarding Tests (`superlobster-admin.test.ts`)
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
import { isValidAdminToken } from '../src/server/config/envValidator.js';
import { loadRuntimeConfig } from '../src/server/config/storageConfig.js';
import { type DatabaseContext, openDatabases } from '../src/server/database/connection.js';
import { ShardedBlobStore } from '../src/server/storage/blobStore.js';
import { createFieldCipher } from '../src/server/utils/fieldEncryption.js';

async function startTestServer(envOverrides: Record<string, string>) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-superlobster-'));
  const dbKey = crypto.randomBytes(32).toString('base64url');
  const config = loadRuntimeConfig({
    NODE_ENV: 'test',
    DATA_DIR: tmpDir,
    DB_ENCRYPTION_KEY: dbKey,
    MAX_ASSET_MB: '50',
    LIBRARY_QUOTA_MB: '500',
    ...envOverrides,
  });

  const dbCtx = openDatabases(config.dataDir);
  const blobStore = new ShardedBlobStore(config.dataDir);
  const fieldCipher = createFieldCipher(config.dbEncryptionKey);
  const app = createApp({ config, dbCtx, blobStore, fieldCipher });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address() as AddressInfo;

  return {
    tmpDir,
    config,
    dbCtx,
    blobStore,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: async () => {
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
      dbCtx.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

describe('SuperLobster Control Plane & Multi-User Gate', () => {
  it('validates ADMIN_TOKEN minimum entropy and denylist', () => {
    assert.equal(isValidAdminToken(undefined), false);
    assert.equal(isValidAdminToken(''), false);
    assert.equal(isValidAdminToken('short'), false);
    assert.equal(isValidAdminToken('changeme'), false);
    assert.equal(isValidAdminToken('aaaaaaaaaaaaaaaaaaaaaaaa'), false);
    assert.equal(isValidAdminToken('9f8e7d6c5b4a32109f8e7d6c5b4a3210'), true);
  });

  it('seals all /api/admin/* endpoints with HTTP 503 when ADMIN_TOKEN is unset or weak', async () => {
    const sealed = await startTestServer({ ADMIN_TOKEN: 'changeme' });
    try {
      const authRes = await fetch(`${sealed.baseUrl}/api/admin/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'changeme' }),
      });
      assert.equal(authRes.status, 503);

      const verifyRes = await fetch(`${sealed.baseUrl}/api/admin/verify`);
      assert.equal(verifyRes.status, 503);

      const statusRes = await fetch(`${sealed.baseUrl}/api/admin/status`);
      assert.equal(statusRes.status, 503);
    } finally {
      await sealed.close();
    }
  });

  describe('Armed SuperLobster Instance', () => {
    const adminToken = crypto.randomBytes(24).toString('hex');
    let srv: Awaited<ReturnType<typeof startTestServer>>;
    let adminCookie = '';
    let user1Uuid = '';
    let user1Token = '';
    let user2Uuid = '';

    before(async () => {
      srv = await startTestServer({
        ADMIN_TOKEN: adminToken,
        DISABLE_SIGNUPS: 'true',
      });
    });

    after(async () => {
      await srv.close();
    });

    it('enforces Genesis #1 immunity even when DISABLE_SIGNUPS=true, then locks #2', async () => {
      const s0 = await (await fetch(`${srv.baseUrl}/api/public/signup-status`)).json();
      assert.equal(s0.data.initialized, false);
      assert.equal(s0.data.signupsAllowed, true);
      assert.equal(s0.data.reason, 'first_user_genesis');

      const hu1 = generateClawKey();
      const keyHash1 = await sha256Hex(hu1);
      user1Uuid = generateUuid();
      const r1 = await fetch(`${srv.baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uuid: user1Uuid, username: 'genesis_lucas', keyHash: keyHash1 }),
      });
      assert.equal(r1.status, 201);

      const tok1 = await (
        await fetch(`${srv.baseUrl}/api/auth/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keyHash: keyHash1 }),
        })
      ).json();
      user1Token = tok1.data.token;

      const s1 = await (await fetch(`${srv.baseUrl}/api/public/signup-status`)).json();
      assert.equal(s1.data.initialized, true);
      assert.equal(s1.data.signupsAllowed, false);
      assert.equal(s1.data.disableSignupsEnforced, true);
      assert.equal(s1.data.reason, 'env_disabled');

      const hu2 = generateClawKey();
      const r2 = await fetch(`${srv.baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uuid: generateUuid(),
          username: 'blocked_user',
          keyHash: await sha256Hex(hu2),
        }),
      });
      assert.equal(r2.status, 403);
    });

    it('rejects bad ADMIN_TOKEN, issues HttpOnly cookie on good token, and enforces cross-guard isolation', async () => {
      const badRes = await fetch(`${srv.baseUrl}/api/admin/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'wrong-token-value-1234' }),
      });
      assert.equal(badRes.status, 401);

      const goodRes = await fetch(`${srv.baseUrl}/api/admin/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: adminToken }),
      });
      assert.equal(goodRes.status, 200);
      const setCookie = goodRes.headers.get('set-cookie') ?? '';
      assert.match(setCookie, /hc_admin_session=[0-9a-f]{64}/);
      assert.match(setCookie, /HttpOnly/);
      assert.match(setCookie, /SameSite=Strict/);
      assert.doesNotMatch(setCookie, /; Secure/i);

      adminCookie = setCookie.split(';')[0]!;

      // Admin cookie cannot authenticate user routes
      const adminAsUser = await fetch(`${srv.baseUrl}/api/auth/me`, {
        headers: { Cookie: adminCookie },
      });
      assert.equal(adminAsUser.status, 401);

      // User Bearer token cannot authenticate admin routes
      const userAsAdmin = await fetch(`${srv.baseUrl}/api/admin/users`, {
        headers: { Authorization: `Bearer ${user1Token}` },
      });
      assert.equal(userAsAdmin.status, 401);

      // Admin cookie verifies cleanly
      const verify = await fetch(`${srv.baseUrl}/api/admin/verify`, {
        headers: { Cookie: adminCookie },
      });
      assert.equal(verify.status, 200);
    });

    it('mints a single-use invite link, registers User #2, and burns the invite atomically', async () => {
      const mintRes = await fetch(`${srv.baseUrl}/api/admin/invites`, {
        method: 'POST',
        headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'Guest Phone', ttlHours: 24 }),
      });
      assert.equal(mintRes.status, 201);
      const mintJson = await mintRes.json();
      const inviteToken = mintJson.data.inviteToken as string;
      assert.match(inviteToken, /^inv_[0-9a-f]{48}$/);

      const statusWithInvite = await (
        await fetch(`${srv.baseUrl}/api/public/signup-status?invite=${encodeURIComponent(inviteToken)}`)
      ).json();
      assert.equal(statusWithInvite.data.signupsAllowed, true);
      assert.equal(statusWithInvite.data.inviteValid, true);
      assert.equal(statusWithInvite.data.reason, 'invite_valid');

      const hu2 = generateClawKey();
      user2Uuid = generateUuid();
      const reg2 = await fetch(`${srv.baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uuid: user2Uuid,
          username: 'invited_guest',
          keyHash: await sha256Hex(hu2),
          inviteToken,
        }),
      });
      assert.equal(reg2.status, 201);

      // Replay must be rejected
      const replay = await fetch(`${srv.baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uuid: generateUuid(),
          username: 'replay_user',
          keyHash: await sha256Hex(generateClawKey()),
          inviteToken,
        }),
      });
      assert.equal(replay.status, 403);
    });

    it('returns strict non-PII user summaries, respects env override on settings, and runs online DB backups', async () => {
      const usersRes = await (
        await fetch(`${srv.baseUrl}/api/admin/users`, { headers: { Cookie: adminCookie } })
      ).json();
      assert.equal(usersRes.data.users.length, 2);
      for (const u of usersRes.data.users as Array<Record<string, unknown>>) {
        assert.equal('key_hash' in u, false);
        assert.equal('wrapped_fek' in u, false);
        assert.equal('displayName' in u, false);
        assert.equal('avatarData' in u, false);
      }

      // Env lock check on allow_signups
      const lockRes = await fetch(`${srv.baseUrl}/api/admin/settings`, {
        method: 'PATCH',
        headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ allow_signups: true }),
      });
      assert.equal(lockRes.status, 409);

      // Valid settings update
      const patchRes = await fetch(`${srv.baseUrl}/api/admin/settings`, {
        method: 'PATCH',
        headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ default_user_quota_gb: 100 }),
      });
      assert.equal(patchRes.status, 200);
      const patchJson = await patchRes.json();
      assert.equal(patchJson.data.default_user_quota_gb, 100);

      // Online SQLite backup + manifest
      const backupRes = await fetch(`${srv.baseUrl}/api/admin/backup`, {
        method: 'POST',
        headers: { Cookie: adminCookie },
      });
      assert.equal(backupRes.status, 201);
      const backupJson = await backupRes.json();
      assert.ok(fs.existsSync(path.join(srv.config.dataDir, 'backups', backupJson.data.dbFile)));
      assert.ok(fs.existsSync(path.join(srv.config.dataDir, 'backups', backupJson.data.auditFile)));
      assert.ok(fs.existsSync(path.join(srv.config.dataDir, 'backups', backupJson.data.manifestFile)));
    });

    it('cascade-deletes target account and unlinks sharded .enc blobs from disk', async () => {
      // Stage realistic encrypted original + thumb blobs linked to user2Uuid
      const origBlobId = generateUuid();
      const thumbBlobId = generateUuid();
      const origHex = origBlobId.replace(/-/g, '');
      const thumbHex = thumbBlobId.replace(/-/g, '');
      const origDir = path.join(srv.config.dataDir, 'blobs', 'originals', origHex.slice(0, 2), origHex.slice(2, 4));
      const thumbDir = path.join(srv.config.dataDir, 'blobs', 'thumbs', thumbHex.slice(0, 2), thumbHex.slice(2, 4));
      fs.mkdirSync(origDir, { recursive: true });
      fs.mkdirSync(thumbDir, { recursive: true });
      const origPath = path.join(origDir, `${origBlobId}.enc`);
      const thumbPath = path.join(thumbDir, `${thumbBlobId}.enc`);
      fs.writeFileSync(origPath, Buffer.from('HC01_TEST_ORIG'));
      fs.writeFileSync(thumbPath, Buffer.from('HC01_TEST_THUMB'));

      const now = new Date().toISOString();
      srv.dbCtx.db
        .prepare(
          `INSERT INTO assets (
            id, owner_uuid, dedup_hmac, media_kind, width, height, duration_ms, size_bytes,
            captured_at_ms, captured_year, captured_month, captured_day,
            orig_blob_id, thumb_blob_id, wrapped_fek, private_exif, file_name, mime_type,
            created_at, updated_at
          ) VALUES (?, ?, ?, 'image', 100, 100, 0, 128, 1700000000000, 2023, 11, 14, ?, ?, 'wrapped', 'exif', 'test.jpg', 'image/jpeg', ?, ?)`,
        )
        .run(generateUuid(), user2Uuid, crypto.randomBytes(16).toString('hex'), origBlobId, thumbBlobId, now, now);

      assert.equal(fs.existsSync(origPath), true);
      assert.equal(fs.existsSync(thumbPath), true);

      // Mismatched confirmation must fail
      const badDel = await fetch(`${srv.baseUrl}/api/admin/users/${user2Uuid}`, {
        method: 'DELETE',
        headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmUsername: 'wrong_name' }),
      });
      assert.equal(badDel.status, 400);

      // Matching confirmation deletes DB rows + unlinks blobs
      const okDel = await fetch(`${srv.baseUrl}/api/admin/users/${user2Uuid}`, {
        method: 'DELETE',
        headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmUsername: 'invited_guest' }),
      });
      assert.equal(okDel.status, 200);
      const okJson = await okDel.json();
      assert.equal(okJson.data.reclaimedBlobs, 2);
      assert.equal(fs.existsSync(origPath), false);
      assert.equal(fs.existsSync(thumbPath), false);

      // Audit log captured admin purge & invite creation
      const auditRes = await (
        await fetch(`${srv.baseUrl}/api/admin/audit?action=ADMIN_`, { headers: { Cookie: adminCookie } })
      ).json();
      const actions = (auditRes.data.events as Array<{ action: string }>).map((e) => e.action);
      assert.ok(actions.includes('ADMIN_USER_DELETED'));
      assert.ok(actions.includes('ADMIN_INVITE_CREATED'));

      // Logout clears session cookie
      const logoutRes = await fetch(`${srv.baseUrl}/api/admin/logout`, {
        method: 'POST',
        headers: { Cookie: adminCookie },
      });
      assert.equal(logoutRes.status, 200);
      const afterLogout = await fetch(`${srv.baseUrl}/api/admin/verify`, {
        headers: { Cookie: adminCookie },
      });
      assert.equal(afterLogout.status, 401);
    });
  });
});

void ({} as DatabaseContext);
