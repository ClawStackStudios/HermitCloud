/**
 * HermitCloud Server Bootstrap Entrypoint
 */

import 'dotenv/config';
import type http from 'node:http';
import https from 'node:https';
import { createApp } from './app.js';
import { collectBootEnvDiagnostics } from './config/envValidator.js';
import { loadRuntimeConfig } from './config/storageConfig.js';
import { openDatabases } from './database/connection.js';
import { ShardedBlobStore } from './storage/blobStore.js';
import { readSystemSettingInt, startBackupScheduler } from './utils/backupManager.js';
import { createFieldCipher } from './utils/fieldEncryption.js';
import {
  type TlsMaterials,
  ensureTlsMaterials,
  registerTlsReloadListener,
  setTlsServerActive,
} from './utils/tlsManager.js';
import { sweepExpiredTrash } from './utils/trashSweep.js';

const config = loadRuntimeConfig(process.env);
const dbCtx = openDatabases(config.dataDir);
const blobStore = new ShardedBlobStore(config.dataDir);
const fieldCipher = createFieldCipher(config.dbEncryptionKey);
const diagnostics = collectBootEnvDiagnostics(process.env);

const app = createApp({ config, dbCtx, blobStore, fieldCipher });

const recordUptimePing = () => {
  const bucketMs = Math.floor(Date.now() / 60_000) * 60_000;
  const nowIso = new Date().toISOString();
  dbCtx.db
    .prepare(
      `INSERT INTO uptime_buckets (bucket_ms, status, recorded_at)
       VALUES (?, 'up', ?)
       ON CONFLICT(bucket_ms) DO UPDATE SET recorded_at = excluded.recorded_at`,
    )
    .run(bucketMs, nowIso);

  const retentionDays = readSystemSettingInt(dbCtx, 'uptime_retention_days', 90, 1, 3650);
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  dbCtx.db.prepare('DELETE FROM uptime_buckets WHERE bucket_ms < ?').run(cutoffMs);
};

recordUptimePing();
const uptimeTimer = setInterval(recordUptimePing, 60_000);
uptimeTimer.unref();

const stopBackupScheduler = startBackupScheduler(config.dataDir, dbCtx, blobStore);

const runHourlyMaintenance = () => {
  try {
    blobStore.sweepStaleStaging();
  } catch (err) {
    console.error('[Maintenance] Staging sweep failed:', err);
  }
  try {
    const result = sweepExpiredTrash(dbCtx, blobStore, Date.now(), fieldCipher);
    if (result.purgedCount > 0) {
      console.log(
        `[Maintenance] Trash retention sweep purged ${result.purgedCount} expired asset(s) across ${result.ownersAffected} vault(s).`,
      );
    }
  } catch (err) {
    console.error('[Maintenance] Trash retention sweep failed:', err);
  }
};

runHourlyMaintenance();
const stagingSweepTimer = setInterval(runHourlyMaintenance, 60 * 60 * 1000);
stagingSweepTimer.unref();

function logBootBanner(protocol: 'http' | 'https', tls?: TlsMaterials): void {
  console.log(
    `[HermitCloud] Sovereign Photos active on ${protocol}://0.0.0.0:${config.port} ` +
      `(DATA_DIR=${config.dataDir}, MetadataGuard=${fieldCipher ? 'ON' : 'OFF'}, ` +
      `TLS=${protocol === 'https' ? `${config.tlsMinVersion} (${tls?.mode ?? 'ON'})` : 'OFF'}, ` +
      `DisableSignups=${diagnostics.disableSignups}, SuperLobster=${diagnostics.adminPanelEnabled ? 'ARMED' : 'SEALED'})`,
  );
  if (tls) {
    console.log(
      `[TLS] ${tls.generated ? 'Generated' : 'Loaded'} ${tls.mode} cert at ${tls.certPath} ` +
        `(SHA-256: ${tls.fingerprint})`,
    );
    if (tls.mode === 'SELF_SIGNED') {
      console.log(`[TLS] SANs: ${tls.subjectAltNames.join(', ')}`);
      console.log('[TLS] First visit: accept the self-signed certificate once — it persists across restarts.');
    }
  }
  for (const warn of diagnostics.warnings) {
    console.warn(warn);
  }
  dbCtx.logAudit({
    actorType: 'system',
    actorLabel: 'system:carapace',
    action: 'SYSTEM_START',
    detail: {
      port: config.port,
      protocol,
      tlsMinVersion: protocol === 'https' ? config.tlsMinVersion : null,
      disableSignups: diagnostics.disableSignups,
      superLobsterArmed: diagnostics.adminPanelEnabled,
    },
  });
}

let server: http.Server | https.Server;

async function startServer(): Promise<void> {
  if (config.tlsEnabled) {
    try {
      const tls = await ensureTlsMaterials({
        dataDir: config.dataDir,
        certPath: config.tlsCertPath,
        keyPath: config.tlsKeyPath,
      });
      const httpsServer = https.createServer(
        { key: tls.key, cert: tls.cert, minVersion: config.tlsMinVersion },
        app,
      );
      setTlsServerActive(true);
      registerTlsReloadListener(({ key, cert, fingerprint }) => {
        httpsServer.setSecureContext({ key, cert });
        httpsServer.closeIdleConnections?.();
        console.log(`[TLS] Hot-reloaded HTTPS certificate context (SHA-256: ${fingerprint})`);
      });
      server = httpsServer.listen(config.port, '0.0.0.0', () => logBootBanner('https', tls));
      return;
    } catch (err) {
      setTlsServerActive(false);
      console.error('[TLS] FATAL: Failed to initialize HTTPS listener:', err);
      console.error('[TLS] Refusing silent downgrade to plain HTTP. Fix TLS_CERT_PATH/TLS_KEY_PATH or set TLS_ENABLED=false.');
      dbCtx.close();
      process.exit(1);
    }
  }

  setTlsServerActive(false);
  server = app.listen(config.port, '0.0.0.0', () => logBootBanner('http'));
}

void startServer();

function shutdown(signal: string): void {
  console.log(`[HermitCloud] Received ${signal}, closing server & SQLite connections...`);
  clearInterval(uptimeTimer);
  clearInterval(stagingSweepTimer);
  stopBackupScheduler();
  dbCtx.logAudit({
    actorType: 'system',
    actorLabel: 'system:carapace',
    action: 'SYSTEM_SHUTDOWN',
    detail: { signal },
  });
  if (!server) {
    dbCtx.close();
    process.exit(0);
  }
  server.close(() => {
    dbCtx.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
