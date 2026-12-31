/**
 * HermitCloud Carapace Express 5 Application Factory
 */

import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type Express } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import type { RuntimeConfig } from './config/storageConfig.js';
import type { DatabaseContext } from './database/connection.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createAdminSessionGuard } from './middleware/requireAdmin.js';
import { createAdminRouter } from './routes/admin.js';
import { createAdminOpsRouter } from './routes/adminOps.js';
import { createAdminTlsRouter } from './routes/adminTls.js';
import { createAlbumsRouter } from './routes/albums.js';
import { createAssetsRouter } from './routes/assets.js';
import { createAuthRouter } from './routes/auth.js';
import { createNotificationsRouter } from './routes/notifications.js';
import { createPublicRouter } from './routes/public.js';
import { createSharesRouters } from './routes/shares.js';
import { createTimelineRouter } from './routes/timeline.js';
import { createUploadsRouter } from './routes/uploads.js';
import type { ShardedBlobStore } from './storage/blobStore.js';
import type { FieldCipher } from './utils/fieldEncryption.js';
import { sendErr, sendOk } from './utils/httpEnvelope.js';

export interface AppDependencies {
  config: RuntimeConfig;
  dbCtx: DatabaseContext;
  blobStore: ShardedBlobStore;
  fieldCipher: FieldCipher | null;
  staticDistDir?: string;
}

export function createApp({
  config,
  dbCtx,
  blobStore,
  fieldCipher,
  staticDistDir = path.resolve(process.cwd(), 'dist'),
}: AppDependencies): Express {
  const app = express();

  if (config.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: false, // SPA blob: object URLs & local LAN flexibility
      crossOriginEmbedderPolicy: false,
      hsts: false, // Prevent cached HSTS from locking out browsers if TLS_ENABLED is toggled off
    }),
  );

  app.use(
    cors({
      origin: config.corsOrigin ? config.corsOrigin.split(',').map((s) => s.trim()) : true,
      credentials: true,
    }),
  );

  const authRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.nodeEnv === 'test' ? 2000 : 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'RATE_LIMITED', message: 'Too many authentication attempts' },
  });

  const adminAuthRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.nodeEnv === 'test' ? 2000 : 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'RATE_LIMITED', message: 'Too many SuperLobster authentication attempts' },
  });

  const apiRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: config.nodeEnv === 'test' ? 10_000 : 600,
    skip: (req) => req.path.startsWith('/uploads'),
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'RATE_LIMITED', message: 'Too many API requests' },
  });

  const uploadRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: config.nodeEnv === 'test' ? 20_000 : 3000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'RATE_LIMITED', message: 'Too many upload chunk requests' },
  });

  app.use('/api', apiRateLimiter);
  app.use(express.json({ limit: '2mb' }));

  const authMw = createAuthMiddleware(dbCtx);
  const adminGuard = createAdminSessionGuard(config);
  const { ownerRouter: sharesRouter, publicRouter: publicSharesRouter } = createSharesRouters(
    dbCtx,
    blobStore,
    authMw,
    fieldCipher,
  );

  app.get('/api/health', (_req, res) => {
    sendOk(res, {
      service: 'HermitCloud',
      version: '0.1.0',
      status: 'healthy',
      zeroKnowledge: true,
      machineLearning: false,
      metadataEncryption: Boolean(fieldCipher?.isActive),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/public', createPublicRouter(config, dbCtx));
  app.use('/api/auth', authRateLimiter, createAuthRouter(config, dbCtx, authMw, fieldCipher));
  app.use('/api/admin', createAdminRouter(config, dbCtx, adminGuard, blobStore, adminAuthRateLimiter, fieldCipher));
  app.use('/api/admin', createAdminOpsRouter(config, dbCtx, adminGuard, blobStore));
  app.use('/api/admin/tls', createAdminTlsRouter(config, dbCtx, adminGuard));
  app.use('/api/notifications', createNotificationsRouter(dbCtx, authMw, fieldCipher));
  app.use('/api/timeline', createTimelineRouter(dbCtx, authMw, fieldCipher));
  app.use('/api/uploads', uploadRateLimiter, createUploadsRouter(config, dbCtx, blobStore, authMw, fieldCipher));
  app.use('/api/assets', createAssetsRouter(dbCtx, blobStore, authMw, fieldCipher));
  app.use('/api/albums', createAlbumsRouter(dbCtx, authMw, fieldCipher));
  app.use('/api/shares', sharesRouter);
  app.use('/api/public/shares', publicSharesRouter);

  app.use('/api', (_req, res) => {
    sendErr(res, 404, 'ENDPOINT_NOT_FOUND', 'Requested API endpoint does not exist');
  });

  // Production single-container SPA static bundle serving
  const indexHtmlPath = path.join(staticDistDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(staticDistDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(indexHtmlPath);
    });
  }

  return app;
}
