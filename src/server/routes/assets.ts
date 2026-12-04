/**
 * Media Assets CRUD & Query Router (`/api/assets/*`)
 *
 * Static endpoints (`/batch`, `/trash/empty`) precede dynamic `/:id` routes (Express 5 invariant).
 */

import type { Router as ExpressRouter } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseContext } from '../database/connection.js';
import type { createAuthMiddleware } from '../middleware/auth.js';
import type { ShardedBlobStore } from '../storage/blobStore.js';
import type { FieldCipher } from '../utils/fieldEncryption.js';
import { handleRouteError, sendErr, sendOk } from '../utils/httpEnvelope.js';
import { prepareRead, prepareReadAll, prepareWrite } from '../utils/metadataGuard.js';
import {
  handleBatchAssetMutation,
  handleEmptyTrash,
  streamCiphertextBlob,
} from './assetBatchAndStream.js';
import { serializeAssetRow } from './timeline.js';

export { streamCiphertextBlob };

const PatchAssetSchema = z.object({
  fileName: z.string().trim().min(1).max(512).optional(),
  cameraLabel: z.string().trim().max(160).optional(),
  tags: z.array(z.string().trim().min(1).max(48)).max(50).optional(),
  isFavorite: z.boolean().optional(),
  archived: z.boolean().optional(),
  restoreFromTrash: z.boolean().optional(),
  capturedAtMs: z.number().int().min(0).optional(),
  capturedYear: z.number().int().min(1800).max(3000).optional(),
  capturedMonth: z.number().int().min(1).max(12).optional(),
  capturedDay: z.number().int().min(1).max(31).optional(),
  privateExif: z.string().min(20).max(65536).optional(),
});

export function createAssetsRouter(
  dbCtx: DatabaseContext,
  blobStore: ShardedBlobStore,
  authMw: ReturnType<typeof createAuthMiddleware>,
  fieldCipher: FieldCipher | null,
): ExpressRouter {
  const router = Router();
  router.use(authMw.requireAuth);

  router.get('/', authMw.requirePermission('canRead'), (req, res) => {
    const auth = req.auth!;
    const view = String(req.query.view ?? 'library');
    const conditions: string[] = ['a.owner_uuid = ?'];
    const params: Array<string | number> = [auth.ownerUuid];

    if (view === 'trash') conditions.push('a.trashed_at IS NOT NULL');
    else if (view === 'archive') conditions.push('a.trashed_at IS NULL AND a.archived_at IS NOT NULL');
    else if (view === 'favorites') conditions.push('a.trashed_at IS NULL AND a.is_favorite = 1');
    else if (view === 'all') conditions.push('a.trashed_at IS NULL');
    else conditions.push('a.trashed_at IS NULL AND a.archived_at IS NULL');

    if (req.query.year !== undefined) {
      conditions.push('a.captured_year = ?');
      params.push(Number.parseInt(String(req.query.year), 10));
    }
    if (req.query.month !== undefined) {
      conditions.push('a.captured_month = ?');
      params.push(Number.parseInt(String(req.query.month), 10));
    }
    if (req.query.day !== undefined) {
      conditions.push('a.captured_day = ?');
      params.push(Number.parseInt(String(req.query.day), 10));
    }
    if (req.query.mediaKind === 'image' || req.query.mediaKind === 'video') {
      conditions.push('a.media_kind = ?');
      params.push(String(req.query.mediaKind));
    }

    let joinAlbum = '';
    if (typeof req.query.albumId === 'string' && req.query.albumId.trim()) {
      joinAlbum = 'JOIN album_assets aa ON aa.asset_id = a.id AND aa.album_id = ?';
      params.unshift(req.query.albumId.trim());
    }

    const limit = Math.min(2000, Math.max(1, Number.parseInt(String(req.query.limit ?? '500'), 10) || 500));
    const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0);
    params.push(limit, offset);

    const rawRows = dbCtx.db
      .prepare(`
        SELECT a.*
        FROM assets a
        ${joinAlbum}
        WHERE ${conditions.join(' AND ')}
        ORDER BY a.captured_at_ms DESC, a.created_at DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params) as Array<Record<string, unknown>>;

    const decrypted = prepareReadAll('assets', rawRows, fieldCipher);
    let serialized = decrypted.map((r) => serializeAssetRow(r, auth.actorType));

    const filterTag = typeof req.query.tag === 'string' ? req.query.tag.trim().toLowerCase() : '';
    const filterCamera = typeof req.query.camera === 'string' ? req.query.camera.trim().toLowerCase() : '';
    const filterQuery = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    if (filterTag) {
      serialized = serialized.filter((item) => (item.tags as string[]).some((t) => t.toLowerCase() === filterTag));
    }
    if (filterCamera) {
      serialized = serialized.filter((item) => String(item.cameraLabel).toLowerCase() === filterCamera);
    }
    if (filterQuery) {
      serialized = serialized.filter(
        (item) =>
          String(item.fileName).toLowerCase().includes(filterQuery) ||
          String(item.cameraLabel).toLowerCase().includes(filterQuery) ||
          (item.tags as string[]).some((t) => t.toLowerCase().includes(filterQuery)),
      );
    }

    sendOk(res, { assets: serialized });
  });

  router.post('/batch', authMw.requirePermission('canEdit'), (req, res) =>
    handleBatchAssetMutation(req, res, dbCtx, fieldCipher),
  );

  router.delete('/trash/empty', authMw.requireHuman, (req, res) =>
    handleEmptyTrash(req, res, dbCtx, blobStore),
  );

  router.get('/:id/thumb', authMw.requireHuman, (req, res) => {
    try {
      const row = dbCtx.db
        .prepare('SELECT thumb_blob_id FROM assets WHERE id = ? AND owner_uuid = ?')
        .get(req.params.id, req.auth!.ownerUuid) as { thumb_blob_id: string } | undefined;
      if (!row) {
        sendErr(res, 404, 'NOT_FOUND', 'Asset not found');
        return;
      }
      streamCiphertextBlob(blobStore, 'thumbs', row.thumb_blob_id, req.headers.range, res);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/:id/original', authMw.requireHuman, (req, res) => {
    try {
      const row = dbCtx.db
        .prepare('SELECT orig_blob_id FROM assets WHERE id = ? AND owner_uuid = ?')
        .get(req.params.id, req.auth!.ownerUuid) as { orig_blob_id: string } | undefined;
      if (!row) {
        sendErr(res, 404, 'NOT_FOUND', 'Asset not found');
        return;
      }
      streamCiphertextBlob(blobStore, 'originals', row.orig_blob_id, req.headers.range, res);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/:id', authMw.requirePermission('canRead'), (req, res) => {
    const auth = req.auth!;
    const raw = dbCtx.db
      .prepare('SELECT * FROM assets WHERE id = ? AND owner_uuid = ?')
      .get(req.params.id, auth.ownerUuid) as Record<string, unknown> | undefined;
    if (!raw) {
      sendErr(res, 404, 'NOT_FOUND', 'Asset not found');
      return;
    }
    const dec = prepareRead('assets', raw, fieldCipher);
    sendOk(res, { asset: serializeAssetRow(dec, auth.actorType) });
  });

  router.patch('/:id', authMw.requirePermission('canEdit'), (req, res) => {
    try {
      const auth = req.auth!;
      const body = PatchAssetSchema.parse(req.body);
      if (body.privateExif !== undefined && auth.actorType !== 'human') {
        sendErr(res, 403, 'HUMAN_ONLY', 'Only human sessions may update Layer-1 privateExif envelopes');
        return;
      }

      const existing = dbCtx.db
        .prepare('SELECT * FROM assets WHERE id = ? AND owner_uuid = ?')
        .get(req.params.id, auth.ownerUuid) as Record<string, unknown> | undefined;
      if (!existing) {
        sendErr(res, 404, 'NOT_FOUND', 'Asset not found');
        return;
      }

      const decoded = prepareRead('assets', existing, fieldCipher);
      const nowIso = new Date().toISOString();

      let nextAtMs = Number(decoded.captured_at_ms);
      let nextY = Number(decoded.captured_year);
      let nextM = Number(decoded.captured_month);
      let nextD = Number(decoded.captured_day);

      if (body.capturedAtMs !== undefined) {
        nextAtMs = body.capturedAtMs;
        const d = new Date(nextAtMs);
        nextY = body.capturedYear ?? d.getUTCFullYear();
        nextM = body.capturedMonth ?? d.getUTCMonth() + 1;
        nextD = body.capturedDay ?? d.getUTCDate();
      } else {
        if (body.capturedYear !== undefined) nextY = body.capturedYear;
        if (body.capturedMonth !== undefined) nextM = body.capturedMonth;
        if (body.capturedDay !== undefined) nextD = body.capturedDay;
      }

      const guarded = prepareWrite(
        'assets',
        {
          file_name: body.fileName ?? String(decoded.file_name),
          mime_type: String(decoded.mime_type),
          camera_label: body.cameraLabel ?? String(decoded.camera_label ?? ''),
          tags: body.tags ? JSON.stringify(body.tags) : String(decoded.tags ?? '[]'),
        },
        fieldCipher,
      );

      const nextFav = body.isFavorite !== undefined ? (body.isFavorite ? 1 : 0) : Number(decoded.is_favorite);
      const nextArchived =
        body.archived !== undefined ? (body.archived ? nowIso : null) : (decoded.archived_at as string | null);
      const nextTrashed = body.restoreFromTrash === true ? null : (decoded.trashed_at as string | null);
      const nextPrivateExif = body.privateExif ?? String(decoded.private_exif);

      dbCtx.db
        .prepare(`
          UPDATE assets
          SET file_name = ?, camera_label = ?, tags = ?, is_favorite = ?,
              archived_at = ?, trashed_at = ?, captured_at_ms = ?,
              captured_year = ?, captured_month = ?, captured_day = ?,
              private_exif = ?, updated_at = ?
          WHERE id = ? AND owner_uuid = ?
        `)
        .run(
          guarded.file_name,
          guarded.camera_label,
          guarded.tags,
          nextFav,
          nextArchived,
          nextTrashed,
          nextAtMs,
          nextY,
          nextM,
          nextD,
          nextPrivateExif,
          nowIso,
          req.params.id,
          auth.ownerUuid,
        );

      const updatedRaw = dbCtx.db
        .prepare('SELECT * FROM assets WHERE id = ? AND owner_uuid = ?')
        .get(req.params.id, auth.ownerUuid) as Record<string, unknown>;
      const updatedDec = prepareRead('assets', updatedRaw, fieldCipher);

      sendOk(res, { asset: serializeAssetRow(updatedDec, auth.actorType) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/:id', authMw.requirePermission('canDelete'), (req, res) => {
    const auth = req.auth!;
    const permanent = req.query.permanent === 'true';

    const row = dbCtx.db
      .prepare('SELECT id, orig_blob_id, thumb_blob_id, trashed_at FROM assets WHERE id = ? AND owner_uuid = ?')
      .get(req.params.id, auth.ownerUuid) as
      | { id: string; orig_blob_id: string; thumb_blob_id: string; trashed_at: string | null }
      | undefined;

    if (!row) {
      sendErr(res, 404, 'NOT_FOUND', 'Asset not found');
      return;
    }

    if (permanent) {
      if (auth.actorType !== 'human') {
        sendErr(res, 403, 'HUMAN_ONLY', 'Permanent destruction requires a human ClawKey session');
        return;
      }
      dbCtx.db.prepare('DELETE FROM assets WHERE id = ? AND owner_uuid = ?').run(row.id, auth.ownerUuid);
      blobStore.deleteBlobIfExists('thumbs', row.thumb_blob_id);
      blobStore.deleteBlobIfExists('originals', row.orig_blob_id);

      dbCtx.logAudit({
        ownerUuid: auth.ownerUuid,
        actorType: 'human',
        actorLabel: auth.actorLabel,
        action: 'ASSET_PURGED_PERMANENT',
        targetId: row.id,
        ipAddress: req.ip,
      });
      sendOk(res, { permanentlyDeleted: true });
      return;
    }

    const trashedAt = row.trashed_at ?? new Date().toISOString();
    dbCtx.db
      .prepare('UPDATE assets SET trashed_at = ?, updated_at = ? WHERE id = ? AND owner_uuid = ?')
      .run(trashedAt, trashedAt, row.id, auth.ownerUuid);

    dbCtx.logAudit({
      ownerUuid: auth.ownerUuid,
      actorType: auth.actorType,
      actorLabel: auth.actorLabel,
      action: 'ASSET_MOVED_TO_TRASH',
      targetId: row.id,
      ipAddress: req.ip,
    });
    sendOk(res, { trashed: true, trashedAt });
  });

  return router;
}
