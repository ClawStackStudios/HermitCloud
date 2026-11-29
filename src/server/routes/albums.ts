/**
 * Virtual Albums Routes (`/api/albums/*`)
 *
 * Many-to-many virtual collections over `assets` (zero blob duplication).
 * Supports both human sessions and scoped `lb-` LobsterKeys (`canRead`, `canWrite`,
 * `canEdit`, `canDelete`) so autonomous agents can organize chronological or
 * thematic albums cleanly over Layer 2 metadata.
 */

import { Router } from 'express';
import { z } from 'zod';
import { generateUuid } from '../../lib/crypto/keyGen.js';
import type { DatabaseContext } from '../database/connection.js';
import type { createAuthMiddleware } from '../middleware/auth.js';
import type { FieldCipher } from '../utils/fieldEncryption.js';
import { handleRouteError, sendErr, sendOk } from '../utils/httpEnvelope.js';
import { prepareRead, prepareReadAll, prepareWrite } from '../utils/metadataGuard.js';
import { serializeAssetRow } from './timeline.js';

const CreateAlbumSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000).default(''),
  assetIds: z.array(z.string().uuid()).max(1000).default([]),
});

const PatchAlbumSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(1000).optional(),
  coverAssetId: z.string().uuid().nullable().optional(),
});

const AlbumAssetsSchema = z.object({
  assetIds: z.array(z.string().uuid()).min(1).max(1000),
});

export function createAlbumsRouter(
  dbCtx: DatabaseContext,
  authMw: ReturnType<typeof createAuthMiddleware>,
  fieldCipher: FieldCipher | null,
): Router {
  const router = Router();
  router.use(authMw.requireAuth);

  function serializeAlbum(row: Record<string, unknown>): Record<string, unknown> {
    return {
      id: String(row.id),
      title: String(row.title),
      description: String(row.description ?? ''),
      coverAssetId: row.cover_asset_id ? String(row.cover_asset_id) : null,
      assetCount: Number(row.asset_count ?? 0),
      minCapturedAtMs: row.min_captured_at_ms ? Number(row.min_captured_at_ms) : null,
      maxCapturedAtMs: row.max_captured_at_ms ? Number(row.max_captured_at_ms) : null,
      createdByActor: String(row.created_by_actor ?? 'human'),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  router.get('/', authMw.requirePermission('canRead'), (req, res) => {
    const ownerUuid = req.auth!.ownerUuid;
    const rawRows = dbCtx.db
      .prepare(`
        SELECT
          al.*,
          COUNT(a.id) AS asset_count,
          MIN(a.captured_at_ms) AS min_captured_at_ms,
          MAX(a.captured_at_ms) AS max_captured_at_ms,
          COALESCE(
            al.cover_asset_id,
            (
              SELECT a2.id
              FROM album_assets aa2
              JOIN assets a2 ON a2.id = aa2.asset_id
              WHERE aa2.album_id = al.id AND a2.trashed_at IS NULL
              ORDER BY a2.captured_at_ms DESC
              LIMIT 1
            )
          ) AS resolved_cover_id
        FROM albums al
        LEFT JOIN album_assets aa ON aa.album_id = al.id
        LEFT JOIN assets a ON a.id = aa.asset_id AND a.trashed_at IS NULL
        WHERE al.owner_uuid = ?
        GROUP BY al.id
        ORDER BY al.updated_at DESC
      `)
      .all(ownerUuid) as Array<Record<string, unknown>>;

    const decrypted = prepareReadAll('albums', rawRows, fieldCipher);
    sendOk(res, {
      albums: decrypted.map((r) => ({
        ...serializeAlbum(r),
        coverAssetId: r.resolved_cover_id ? String(r.resolved_cover_id) : null,
      })),
    });
  });

  router.post('/', authMw.requirePermission('canWrite'), (req, res) => {
    try {
      const auth = req.auth!;
      const body = CreateAlbumSchema.parse(req.body);
      const id = generateUuid();
      const nowIso = new Date().toISOString();

      const validAssetIds: string[] = [];
      for (const aid of body.assetIds) {
        const found = dbCtx.db
          .prepare('SELECT id FROM assets WHERE id = ? AND owner_uuid = ? AND trashed_at IS NULL')
          .get(aid, auth.ownerUuid);
        if (found) validAssetIds.push(aid);
      }

      const rawAlbum = {
        id,
        owner_uuid: auth.ownerUuid,
        title: body.title,
        description: body.description,
        cover_asset_id: validAssetIds[0] ?? null,
        created_by_actor: auth.actorLabel,
        created_at: nowIso,
        updated_at: nowIso,
      };
      const guarded = prepareWrite('albums', rawAlbum, fieldCipher);

      const createTx = dbCtx.db.transaction(() => {
        dbCtx.db
          .prepare(`
            INSERT INTO albums (
              id, owner_uuid, title, description, cover_asset_id, created_by_actor, created_at, updated_at
            ) VALUES (@id, @owner_uuid, @title, @description, @cover_asset_id, @created_by_actor, @created_at, @updated_at)
          `)
          .run(guarded);

        const linkStmt = dbCtx.db.prepare(
          'INSERT OR IGNORE INTO album_assets (album_id, asset_id, added_at) VALUES (?, ?, ?)',
        );
        for (const aid of validAssetIds) {
          linkStmt.run(id, aid, nowIso);
        }
      });

      createTx();
      dbCtx.logAudit({
        ownerUuid: auth.ownerUuid,
        actorType: auth.actorType,
        actorLabel: auth.actorLabel,
        action: 'ALBUM_CREATED',
        targetId: id,
        ipAddress: req.ip,
        detail: { initialAssets: validAssetIds.length },
      });

      sendOk(
        res,
        {
          album: serializeAlbum({ ...rawAlbum, asset_count: validAssetIds.length }),
        },
        201,
      );
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/:id', authMw.requirePermission('canRead'), (req, res) => {
    const auth = req.auth!;
    const rawAlbum = dbCtx.db
      .prepare('SELECT * FROM albums WHERE id = ? AND owner_uuid = ?')
      .get(req.params.id, auth.ownerUuid) as Record<string, unknown> | undefined;
    if (!rawAlbum) {
      sendErr(res, 404, 'NOT_FOUND', 'Album not found');
      return;
    }

    const rawAssets = dbCtx.db
      .prepare(`
        SELECT a.*
        FROM album_assets aa
        JOIN assets a ON a.id = aa.asset_id
        WHERE aa.album_id = ? AND a.owner_uuid = ? AND a.trashed_at IS NULL
        ORDER BY a.captured_at_ms DESC
      `)
      .all(req.params.id, auth.ownerUuid) as Array<Record<string, unknown>>;

    const decAlbum = prepareRead('albums', rawAlbum, fieldCipher);
    const decAssets = prepareReadAll('assets', rawAssets, fieldCipher);

    sendOk(res, {
      album: serializeAlbum({ ...decAlbum, asset_count: decAssets.length }),
      assets: decAssets.map((a) => serializeAssetRow(a, auth.actorType)),
    });
  });

  router.patch('/:id', authMw.requirePermission('canEdit'), (req, res) => {
    try {
      const auth = req.auth!;
      const body = PatchAlbumSchema.parse(req.body);
      const rawAlbum = dbCtx.db
        .prepare('SELECT * FROM albums WHERE id = ? AND owner_uuid = ?')
        .get(req.params.id, auth.ownerUuid) as Record<string, unknown> | undefined;
      if (!rawAlbum) {
        sendErr(res, 404, 'NOT_FOUND', 'Album not found');
        return;
      }

      const dec = prepareRead('albums', rawAlbum, fieldCipher);
      const nextCover =
        body.coverAssetId === undefined ? (dec.cover_asset_id as string | null) : body.coverAssetId;
      if (nextCover) {
        const assetExists = dbCtx.db
          .prepare('SELECT 1 FROM assets WHERE id = ? AND owner_uuid = ?')
          .get(nextCover, auth.ownerUuid);
        if (!assetExists) {
          sendErr(res, 404, 'NOT_FOUND', 'Cover asset not found');
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const nextTitle = body.title ?? String(dec.title);
      const nextDesc = body.description ?? String(dec.description ?? '');
      const guarded = prepareWrite('albums', { title: nextTitle, description: nextDesc }, fieldCipher);

      dbCtx.db
        .prepare('UPDATE albums SET title = ?, description = ?, cover_asset_id = ?, updated_at = ? WHERE id = ? AND owner_uuid = ?')
        .run(guarded.title, guarded.description, nextCover, nowIso, req.params.id, auth.ownerUuid);

      sendOk(res, {
        album: serializeAlbum({
          ...dec,
          title: nextTitle,
          description: nextDesc,
          cover_asset_id: nextCover,
          updated_at: nowIso,
        }),
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/:id/assets', authMw.requirePermission('canEdit'), (req, res) => {
    try {
      const auth = req.auth!;
      const { assetIds } = AlbumAssetsSchema.parse(req.body);
      const album = dbCtx.db
        .prepare('SELECT id, cover_asset_id FROM albums WHERE id = ? AND owner_uuid = ?')
        .get(req.params.id, auth.ownerUuid) as { id: string; cover_asset_id: string | null } | undefined;
      if (!album) {
        sendErr(res, 404, 'NOT_FOUND', 'Album not found');
        return;
      }

      const nowIso = new Date().toISOString();
      let added = 0;
      let firstValid: string | null = null;
      const addTx = dbCtx.db.transaction(() => {
        const checkAsset = dbCtx.db.prepare('SELECT id FROM assets WHERE id = ? AND owner_uuid = ?');
        const insertLink = dbCtx.db.prepare(
          'INSERT OR IGNORE INTO album_assets (album_id, asset_id, added_at) VALUES (?, ?, ?)',
        );
        for (const aid of assetIds) {
          if (!checkAsset.get(aid, auth.ownerUuid)) continue;
          if (!firstValid) firstValid = aid;
          const info = insertLink.run(album.id, aid, nowIso);
          added += info.changes;
        }
        const cover = album.cover_asset_id ?? firstValid;
        dbCtx.db
          .prepare('UPDATE albums SET cover_asset_id = ?, updated_at = ? WHERE id = ?')
          .run(cover, nowIso, album.id);
      });

      addTx();
      sendOk(res, { added });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/:id/assets/:assetId', authMw.requirePermission('canEdit'), (req, res) => {
    const auth = req.auth!;
    const album = dbCtx.db
      .prepare('SELECT id FROM albums WHERE id = ? AND owner_uuid = ?')
      .get(req.params.id, auth.ownerUuid);
    if (!album) {
      sendErr(res, 404, 'NOT_FOUND', 'Album not found');
      return;
    }
    const result = dbCtx.db
      .prepare('DELETE FROM album_assets WHERE album_id = ? AND asset_id = ?')
      .run(req.params.id, req.params.assetId);
    sendOk(res, { removed: result.changes > 0 });
  });

  router.delete('/:id', authMw.requirePermission('canDelete'), (req, res) => {
    const auth = req.auth!;
    const result = dbCtx.db
      .prepare('DELETE FROM albums WHERE id = ? AND owner_uuid = ?')
      .run(req.params.id, auth.ownerUuid);
    if (result.changes === 0) {
      sendErr(res, 404, 'NOT_FOUND', 'Album not found');
      return;
    }
    dbCtx.logAudit({
      ownerUuid: auth.ownerUuid,
      actorType: auth.actorType,
      actorLabel: auth.actorLabel,
      action: 'ALBUM_DELETED',
      targetId: String(req.params.id),
      ipAddress: req.ip,
    });
    sendOk(res, { deleted: true });
  });

  return router;
}
