import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createApp } from '../src/server/app.js';
import { resolveTlsEnabled, resolveTlsMinVersion } from '../src/server/config/envValidator.js';
import { loadRuntimeConfig } from '../src/server/config/storageConfig.js';
import { openDatabases } from '../src/server/database/connection.js';
import { ShardedBlobStore } from '../src/server/storage/blobStore.js';
import { createFieldCipher } from '../src/server/utils/fieldEncryption.js';
import {
  collectSubjectAltNames,
  ensureTlsMaterials,
  generateAndPersistCertificate,
  registerTlsReloadListener,
} from '../src/server/utils/tlsManager.js';

describe('Native TLS 1.3 Certificate Manager', () => {
  it('resolves TLS_ENABLED and TLS_MIN_VERSION defaults cleanly for prod vs dev/test', () => {
    assert.equal(resolveTlsEnabled({}, 'production'), true);
    assert.equal(resolveTlsEnabled({}, 'development'), false);
    assert.equal(resolveTlsEnabled({}, 'test'), false);
    assert.equal(resolveTlsEnabled({ TLS_ENABLED: 'false' }, 'production'), false);
    assert.equal(resolveTlsEnabled({ TLS_ENABLED: 'true' }, 'development'), true);
    assert.equal(resolveTlsMinVersion({}), 'TLSv1.3');
    assert.equal(resolveTlsMinVersion({ TLS_MIN_VERSION: 'TLSv1.2' }), 'TLSv1.2');
    assert.equal(resolveTlsMinVersion({ TLS_MIN_VERSION: 'TLSv1.0' }), 'TLSv1.3');
  });

  it('collects localhost, loopback, and non-internal interface SAN entries', () => {
    const sans = collectSubjectAltNames({
      eth0: [
        { address: '192.168.1.42', netmask: '255.255.255.0', family: 'IPv4', mac: '00:00:00:00:00:00', internal: false, cidr: '192.168.1.42/24' },
        { address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', mac: '00:00:00:00:00:00', internal: true, cidr: '127.0.0.1/8' },
      ],
    });
    assert.ok(sans.some((s) => s.type === 2 && s.value === 'localhost'));
    assert.ok(sans.some((s) => s.type === 7 && s.ip === '127.0.0.1'));
    assert.ok(sans.some((s) => s.type === 7 && s.ip === '::1'));
    assert.ok(sans.some((s) => s.type === 7 && s.ip === '192.168.1.42'));
  });

  it('generates persistent 0o600 EC P-256 certs, reuses TOFU fingerprint, and rejects partial BYO config', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-tls-test-'));
    try {
      const first = await ensureTlsMaterials({ dataDir: tmpDir });
      assert.equal(first.generated, true);
      assert.equal(first.mode, 'SELF_SIGNED');
      assert.match(first.fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
      assert.equal(fs.statSync(first.keyPath).mode & 0o777, 0o600);
      assert.equal(fs.statSync(first.certPath).mode & 0o777, 0o600);

      const second = await ensureTlsMaterials({ dataDir: tmpDir });
      assert.equal(second.generated, false);
      assert.equal(second.fingerprint, first.fingerprint);

      await assert.rejects(
        () => ensureTlsMaterials({ dataDir: tmpDir, certPath: first.certPath }),
        /must both be set together/i,
      );

      let reloadedFingerprint = '';
      registerTlsReloadListener(({ fingerprint }) => {
        reloadedFingerprint = fingerprint;
      });
      const rotated = await generateAndPersistCertificate(tmpDir);
      assert.notEqual(rotated.fingerprint, first.fingerprint);
      assert.equal(reloadedFingerprint, rotated.fingerprint);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('completes a live TLSv1.3 handshake using the generated self-signed certificate', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-tls-live-'));
    try {
      const tls = await ensureTlsMaterials({ dataDir: tmpDir });
      const srv = https.createServer({ key: tls.key, cert: tls.cert, minVersion: 'TLSv1.3' }, (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
      try {
        const port = (srv.address() as AddressInfo).port;
        const protocol = await new Promise<string | null>((resolve, reject) => {
          const req = https.request(
            { host: '127.0.0.1', port, path: '/', method: 'GET', rejectUnauthorized: false },
            (res) => {
              const socket = res.socket as import('node:tls').TLSSocket;
              res.resume();
              res.on('end', () => resolve(socket.getProtocol()));
            },
          );
          req.on('error', reject);
          req.end();
        });
        assert.equal(protocol, 'TLSv1.3');

        await assert.rejects(
          () =>
            new Promise<void>((resolve, reject) => {
              const req = https.request(
                {
                  host: '127.0.0.1',
                  port,
                  path: '/',
                  method: 'GET',
                  maxVersion: 'TLSv1.2',
                  rejectUnauthorized: false,
                },
                (res) => {
                  res.resume();
                  res.on('end', () => resolve());
                },
              );
              req.on('error', reject);
              req.end();
            }),
        );
      } finally {
        await new Promise<void>((resolve) => srv.close(() => resolve()));
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('gates /api/admin/tls/* behind ADMIN_TOKEN, serves public cert.pem, and rotates self-signed certs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-admin-tls-'));
    const adminToken = crypto.randomBytes(24).toString('hex');
    const config = loadRuntimeConfig({
      NODE_ENV: 'test',
      DATA_DIR: tmpDir,
      ADMIN_TOKEN: adminToken,
      TLS_ENABLED: 'true',
      TLS_MIN_VERSION: 'TLSv1.3',
    });
    const initial = await ensureTlsMaterials({ dataDir: tmpDir });
    const dbCtx = openDatabases(tmpDir);
    const blobStore = new ShardedBlobStore(tmpDir);
    const fieldCipher = createFieldCipher(config.dbEncryptionKey);
    const app = createApp({ config, dbCtx, blobStore, fieldCipher });
    const srv = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => srv.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      // Unauthenticated probe must return 401
      const unauth = await fetch(`${baseUrl}/api/admin/tls/status`);
      assert.equal(unauth.status, 401);

      // Sign into SuperLobster to obtain hc_admin_session cookie
      const loginRes = await fetch(`${baseUrl}/api/admin/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: adminToken }),
      });
      assert.equal(loginRes.status, 200);
      const cookie = (loginRes.headers.get('set-cookie') ?? '').split(';')[0];
      const headers = { Cookie: cookie, 'Content-Type': 'application/json' };

      // Status reports TLS 1.3 SELF_SIGNED with matching fingerprint
      const statusRes = await fetch(`${baseUrl}/api/admin/tls/status`, { headers });
      assert.equal(statusRes.status, 200);
      const statusData = (await statusRes.json()).data;
      assert.equal(statusData.enabled, true);
      assert.equal(statusData.mode, 'SELF_SIGNED');
      assert.equal(statusData.protocol, 'TLS 1.3');
      assert.equal(statusData.fingerprint, initial.fingerprint);

      // /cert downloads public PEM only (never private key)
      const certRes = await fetch(`${baseUrl}/api/admin/tls/cert`, { headers });
      assert.equal(certRes.status, 200);
      const pemText = await certRes.text();
      assert.match(pemText, /-----BEGIN CERTIFICATE-----/);
      assert.equal(pemText.includes('PRIVATE KEY'), false);

      // /generate rotates cert and logs TLS_CERT_REGENERATED to audit.sqlite
      const genRes = await fetch(`${baseUrl}/api/admin/tls/generate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      assert.equal(genRes.status, 200);
      const genData = (await genRes.json()).data;
      assert.notEqual(genData.fingerprint, initial.fingerprint);

      const auditRow = dbCtx.auditDb
        .prepare("SELECT action FROM audit_events WHERE action = 'TLS_CERT_REGENERATED'")
        .get() as { action: string } | undefined;
      assert.equal(auditRow?.action, 'TLS_CERT_REGENERATED');

      // /api/admin/status includes tls summary
      const adminStatusRes = await fetch(`${baseUrl}/api/admin/status`, { headers });
      assert.equal(adminStatusRes.status, 200);
      const adminStatusData = (await adminStatusRes.json()).data;
      assert.equal(adminStatusData.tls.fingerprint, genData.fingerprint);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      dbCtx.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects /api/admin/tls/generate when TLS is disabled or BYO certs are active', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-admin-tls-guards-'));
    const adminToken = crypto.randomBytes(24).toString('hex');
    const byoMaterials = await ensureTlsMaterials({ dataDir: path.join(tmpDir, 'byo-src') });

    const runScenario = async (env: Record<string, string>) => {
      const subDir = fs.mkdtempSync(path.join(tmpDir, 'run-'));
      const config = loadRuntimeConfig({ NODE_ENV: 'test', DATA_DIR: subDir, ADMIN_TOKEN: adminToken, ...env });
      const dbCtx = openDatabases(subDir);
      const blobStore = new ShardedBlobStore(subDir);
      const app = createApp({ config, dbCtx, blobStore, fieldCipher: null });
      const srv = app.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => srv.once('listening', resolve));
      const baseUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      try {
        const loginRes = await fetch(`${baseUrl}/api/admin/auth`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: adminToken }),
        });
        const cookie = (loginRes.headers.get('set-cookie') ?? '').split(';')[0];
        const headers = { Cookie: cookie, 'Content-Type': 'application/json' };
        const genRes = await fetch(`${baseUrl}/api/admin/tls/generate`, {
          method: 'POST',
          headers,
          body: JSON.stringify({}),
        });
        const certRes = await fetch(`${baseUrl}/api/admin/tls/cert`, { headers });
        return { genStatus: genRes.status, genBody: await genRes.json(), certStatus: certRes.status };
      } finally {
        await new Promise<void>((resolve) => srv.close(() => resolve()));
        dbCtx.close();
      }
    };

    try {
      const disabled = await runScenario({ TLS_ENABLED: 'false' });
      assert.equal(disabled.genStatus, 400);
      assert.equal(disabled.genBody.error, 'TLS_DISABLED');
      assert.equal(disabled.certStatus, 404);

      const byo = await runScenario({
        TLS_ENABLED: 'true',
        TLS_CERT_PATH: byoMaterials.certPath,
        TLS_KEY_PATH: byoMaterials.keyPath,
      });
      assert.equal(byo.genStatus, 400);
      assert.equal(byo.genBody.error, 'BYO_CERT_ACTIVE');
      assert.equal(byo.certStatus, 200);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
