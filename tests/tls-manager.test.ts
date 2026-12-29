import assert from 'node:assert/strict';
import fs from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { resolveTlsEnabled, resolveTlsMinVersion } from '../src/server/config/envValidator.js';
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
});
