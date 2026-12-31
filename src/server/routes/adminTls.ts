/**
 * SuperLobster Transport & TLS Management Routes (`/api/admin/tls/*`)
 *
 * Strictly gated by `adminGuard.requireAdmin` (`ADMIN_TOKEN` + `hc_admin_session`).
 * Never exposes `key.pem` — `/cert` serves the public `cert.pem` only.
 */

import fs from 'node:fs';
import { Router } from 'express';
import type { RuntimeConfig } from '../config/storageConfig.js';
import type { DatabaseContext } from '../database/connection.js';
import type { createAdminSessionGuard } from '../middleware/requireAdmin.js';
import { handleRouteError, sendErr, sendOk } from '../utils/httpEnvelope.js';
import { generateAndPersistCertificate, getTlsRuntimeStatus } from '../utils/tlsManager.js';

export function createAdminTlsRouter(
  config: RuntimeConfig,
  dbCtx: DatabaseContext,
  guard: ReturnType<typeof createAdminSessionGuard>,
): Router {
  const router = Router();
  router.use(guard.requireAdmin);

  router.get('/status', (_req, res) => {
    sendOk(res, getTlsRuntimeStatus(config));
  });

  router.post('/generate', async (req, res) => {
    try {
      if (!config.tlsEnabled) {
        sendErr(
          res,
          400,
          'TLS_DISABLED',
          'Cannot regenerate certificate while TLS_ENABLED is false (Cloudflare Tunnel / reverse-proxy mode).',
        );
        return;
      }

      if (config.tlsCertPath && config.tlsKeyPath) {
        sendErr(
          res,
          400,
          'BYO_CERT_ACTIVE',
          'Cannot regenerate certificate while Bring-Your-Own certificates (TLS_CERT_PATH / TLS_KEY_PATH) are configured.',
        );
        return;
      }

      const materials = await generateAndPersistCertificate(config.dataDir);
      dbCtx.logAudit({
        actorType: 'system',
        actorLabel: 'superlobster',
        action: 'TLS_CERT_REGENERATED',
        ipAddress: req.ip,
        detail: {
          mode: materials.mode,
          expiresAt: materials.expiresAt,
          sanCount: materials.subjectAltNames.length,
        },
      });

      sendOk(res, getTlsRuntimeStatus(config));
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/cert', (_req, res) => {
    const status = getTlsRuntimeStatus(config);
    if (!status.enabled || !status.certPath || !fs.existsSync(status.certPath)) {
      sendErr(res, 404, 'CERT_NOT_FOUND', 'No active TLS certificate file is available for download.');
      return;
    }

    const pem = fs.readFileSync(status.certPath, 'utf8');
    if (!pem.includes('-----BEGIN CERTIFICATE-----')) {
      sendErr(res, 500, 'INVALID_CERT', 'Configured certificate path does not contain a valid PEM certificate.');
      return;
    }

    res.setHeader('Content-Type', 'application/x-pem-file');
    res.setHeader('Content-Disposition', 'attachment; filename="hermitcloud-cert.pem"');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(pem);
  });

  return router;
}
