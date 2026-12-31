/**
 * Zero-Knowledge Chunked Media Ingestion Routes (`/api/uploads/*`)
 *
 * Strictly `requireHuman` (only human sessions hold the `hu-` ShellKey to seal pixels).
 * Enforces pre-stream HTTP 413 fast-rejection against both `maxAssetBytes` and remaining
 * owner `quota_bytes` before staging chunks to disk.
 */

import express, { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import type { RuntimeConfig } from '../config/storageConfig.js';
import type { DatabaseContext } from '../database/connection.js';
import type { createAuthMiddleware } from '../middleware/auth.js';
import type { ShardedBlobStore } from '../storage/blobStore.js';
import type { FieldCipher } from '../utils/fieldEncryption.js';
import { handleRouteError, sendErr, sendOk } from '../utils/httpEnvelope.js';
import { prepareWrite } from '../utils/metadataGuard.js';
import { emitQuotaWarningIfCrossed } from '../utils/notificationService.js';
import { serializeAssetRow } from './timeline.js';

const DedupCheckSchema = z.object({
  hmacs: z.array(z.string().regex(/^[0-9a-f]{64}$/)).min(1).max(1000),
});

const InitUploadSchema = z.object({
  assetId: z.string().uuid(),
  origBlobId: z.string().uuid(),
  thumbBlobId: z.string().uuid(),
  expectedPlainSizeBytes: z.number().int().min(0),
  expectedChunks: z.number().int().min(1).max(8192),
});

const CompleteUploadSchema = z.object({
  dedupHmac: z.string().regex(/^[0-9a-f]{64}$/),
  mediaKind: z.enum(['image', 'video']),
  width: z.number().int().min(1).max(65535),
  height: z.number().int().min(1).max(65535),
  durationMs: z.number().int().min(0).max(86_400_000).default(0),
  sizeBytes: z.number().int().min(0),
  capturedAtMs: z.number().int().min(0),
  capturedYear: z.number().int().min(1800).max(3000),
  capturedMonth: z.number().int().min(1).max(12),
  capturedDay: z.number().int().min(1).max(31),
  wrappedFek: z.string().min(20).max(4096),
  privateExif: z.string().min(20).max(65536),
  fileName: z.string().trim().min(1).max(512),
  mimeType: z.string().trim().min(3).max(128),
  cameraLabel: z.string().trim().max(160).default(''),
  tags: z.array(z.string().trim().min(1).max(48)).max(50).default([]),
});

function preStreamChunkGuard(maxChunkBytes: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const rawLen = req.headers['content-length'];
    if (rawLen !== undefined) {
      const parsed = Number.parseInt(String(rawLen), 10);
      if (!Number.isNaN(parsed) && parsed > maxChunkBytes) {
        sendErr(res, 413, 'CHUNK_TOO_LARGE', `Chunk exceeds ceiling of ${maxChunkBytes} bytes`);
        return;
      }
    }
    next();
  };
}

export function createUploadsRouter(
  config: RuntimeConfig,
  dbCtx: DatabaseContext,
  blobStore: ShardedBlobStore,
  authMw: ReturnType<typeof createAuthMiddleware>,
  fieldCipher: FieldCipher | null,
): Router {
  const router = Router();
  router.use(authMw.requireAuth);

  const rawBinaryParser = express.raw({
    type: 'application/octet-stream',
    limit: config.maxChunkBytes,
  });

  router.post('/check-dedup', (req, res) => {
    try {
      const ownerUuid = req.auth!.ownerUuid;
      const { hmacs } = DedupCheckSchema.parse(req.body);
      const existing: Record<string, string> = {};

      // Chunk SQLite IN queries by 400 to stay well under SQLite's 999 parameter limit
      for (let i = 0; i < hmacs.length; i += 400) {
        const slice = hmacs.slice(i, i + 400);
        const placeholders = slice.map(() => '?').join(',');
        const rows = dbCtx.db
          .prepare(`SELECT id, dedup_hmac FROM assets WHERE owner_uuid = ? AND dedup_hmac IN (${placeholders})`)
          .all(ownerUuid, ...slice) as Array<{ id: string; dedup_hmac: string }>;
        for (const r of rows) {
          existing[r.dedup_hmac] = r.id;
        }
      }

      sendOk(res, { existing });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/init', (req, res) => {
    try {
      const ownerUuid = req.auth!.ownerUuid;
      const body = InitUploadSchema.parse(req.body);

      if (body.expectedPlainSizeBytes > config.maxAssetBytes) {
        sendErr(
          res,
          413,
          'ASSET_TOO_LARGE',
          `File exceeds maximum allowed asset size (${Math.round(config.maxAssetBytes / (1024 * 1024))} MB)`,
        );
        return;
      }

      const usage = dbCtx.db
        .prepare('SELECT COALESCE(SUM(size_bytes), 0) AS usedBytes FROM assets WHERE owner_uuid = ?')
        .get(ownerUuid) as { usedBytes: number };
      const user = dbCtx.db
        .prepare('SELECT quota_bytes FROM users WHERE uuid = ?')
        .get(ownerUuid) as { quota_bytes: number } | undefined;
      const quotaBytes = user?.quota_bytes ?? config.libraryQuotaBytes;

      if (usage.usedBytes + body.expectedPlainSizeBytes > quotaBytes) {
        sendErr(res, 413, 'QUOTA_EXCEEDED', 'Library storage quota exceeded');
        return;
      }

      const session = blobStore.initStaging({
        ownerUuid,
        assetId: body.assetId,
        origBlobId: body.origBlobId,
        thumbBlobId: body.thumbBlobId,
        expectedPlainSizeBytes: body.expectedPlainSizeBytes,
        expectedChunks: body.expectedChunks,
      });

      sendOk(
        res,
        {
          uploadId: session.uploadId,
          assetId: session.assetId,
          maxChunkBytes: config.maxChunkBytes,
        },
        201,
      );
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/:uploadId', (req, res) => {
    try {
      const session = blobStore.getSession(String(req.params.uploadId), req.auth!.ownerUuid);
      sendOk(res, {
        uploadId: session.uploadId,
        assetId: session.assetId,
        expectedChunks: session.expectedChunks,
        receivedChunks: session.receivedChunks,
        thumbWritten: session.thumbWritten,
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.put('/:uploadId/thumb', preStreamChunkGuard(config.maxChunkBytes), rawBinaryParser, (req, res) => {
    try {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      blobStore.writeStagingThumb(String(req.params.uploadId), req.auth!.ownerUuid, buf);
      sendOk(res, { thumbReceived: true, bytes: buf.byteLength });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.put('/:uploadId/chunk/:index', preStreamChunkGuard(config.maxChunkBytes), rawBinaryParser, (req, res) => {
    try {
      const idx = Number.parseInt(String(req.params.index), 10);
      if (Number.isNaN(idx) || idx < 0) {
        sendErr(res, 400, 'INVALID_CHUNK_INDEX', 'Chunk index must be a non-negative integer');
        return;
      }
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      blobStore.appendStagingChunk(String(req.params.uploadId), req.auth!.ownerUuid, idx, buf);
      sendOk(res, { chunkIndex: idx, bytes: buf.byteLength });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/:uploadId/complete', (req, res) => {
    try {
      const auth = req.auth!;
      const body = CompleteUploadSchema.parse(req.body);
      const session = blobStore.getSession(String(req.params.uploadId), auth.ownerUuid);

      // Check duplicate before committing staging files
      const dup = dbCtx.db
        .prepare('SELECT id FROM assets WHERE owner_uuid = ? AND dedup_hmac = ?')
        .get(auth.ownerUuid, body.dedupHmac) as { id: string } | undefined;
      if (dup) {
        blobStore.abortStaging(session.uploadId, auth.ownerUuid);
        sendOk(res, { duplicate: true, assetId: dup.id });
        return;
      }

      blobStore.commitStaging(session.uploadId, auth.ownerUuid);

      const nowIso = new Date().toISOString();
      const rawRow = {
        id: session.assetId,
        owner_uuid: auth.ownerUuid,
        dedup_hmac: body.dedupHmac,
        media_kind: body.mediaKind,
        width: body.width,
        height: body.height,
        duration_ms: body.durationMs,
        size_bytes: body.sizeBytes,
        captured_at_ms: body.capturedAtMs,
        captured_year: body.capturedYear,
        captured_month: body.capturedMonth,
        captured_day: body.capturedDay,
        orig_blob_id: session.origBlobId,
        thumb_blob_id: session.thumbBlobId,
        wrapped_fek: body.wrappedFek,
        private_exif: body.privateExif,
        file_name: body.fileName,
        mime_type: body.mimeType,
        camera_label: body.cameraLabel,
        tags: JSON.stringify(body.tags),
        is_favorite: 0,
        archived_at: null,
        trashed_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      };

      const guarded = prepareWrite('assets', rawRow, fieldCipher);

      try {
        dbCtx.db
          .prepare(`
            INSERT INTO assets (
              id, owner_uuid, dedup_hmac, media_kind, width, height, duration_ms, size_bytes,
              captured_at_ms, captured_year, captured_month, captured_day,
              orig_blob_id, thumb_blob_id, wrapped_fek, private_exif,
              file_name, mime_type, camera_label, tags,
              is_favorite, archived_at, trashed_at, created_at, updated_at
            ) VALUES (
              @id, @owner_uuid, @dedup_hmac, @media_kind, @width, @height, @duration_ms, @size_bytes,
              @captured_at_ms, @captured_year, @captured_month, @captured_day,
              @orig_blob_id, @thumb_blob_id, @wrapped_fek, @private_exif,
              @file_name, @mime_type, @camera_label, @tags,
              @is_favorite, @archived_at, @trashed_at, @created_at, @updated_at
            )
          `)
          .run(guarded);
      } catch (dbErr) {
        blobStore.deleteBlobIfExists('thumbs', session.thumbBlobId);
        blobStore.deleteBlobIfExists('originals', session.origBlobId);
        throw dbErr;
      }

      dbCtx.logAudit({
        ownerUuid: auth.ownerUuid,
        actorType: 'human',
        actorLabel: auth.actorLabel,
        action: 'ASSET_UPLOADED',
        targetId: session.assetId,
        ipAddress: req.ip,
        detail: { mediaKind: body.mediaKind, sizeBytes: body.sizeBytes },
      });

      const usageAfter = dbCtx.db
        .prepare('SELECT COALESCE(SUM(size_bytes), 0) AS usedBytes FROM assets WHERE owner_uuid = ?')
        .get(auth.ownerUuid) as { usedBytes: number };
      const ownerRow = dbCtx.db
        .prepare('SELECT quota_bytes FROM users WHERE uuid = ?')
        .get(auth.ownerUuid) as { quota_bytes: number } | undefined;
      emitQuotaWarningIfCrossed(dbCtx, fieldCipher, {
        ownerUuid: auth.ownerUuid,
        usedBytes: Number(usageAfter.usedBytes),
        quotaBytes: Number(ownerRow?.quota_bytes ?? config.libraryQuotaBytes),
      });

      sendOk(res, { duplicate: false, asset: serializeAssetRow(rawRow) }, 201);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/:uploadId', (req, res) => {
    try {
      blobStore.abortStaging(String(req.params.uploadId), req.auth!.ownerUuid);
      sendOk(res, { aborted: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  return router;
}
