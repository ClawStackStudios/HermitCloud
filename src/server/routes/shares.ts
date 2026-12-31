/**
 * Zero-Knowledge Share Links Routes (`/api/shares/*` & `/api/public/shares/*`)
 *
 * How Zero-Knowledge Sharing Works:
 * 1. The human owner generates a random `ShareSecret` in the browser and derives `ShareKey`.
 * 2. Each shared asset's 32-byte `FEK` is re-wrapped under `ShareKey` (`share_wrapped_fek`),
 *    alongside an optional GPS-sanitized metadata envelope (`share_sanitized_meta`).
 * 3. `ShareSecret` lives exclusively in the URL `#fragment` (`/s/<token>#<ShareSecret>`),
 *    which browsers NEVER transmit over HTTP.
 * 4. Every `/api/public/shares/*` response sets `Referrer-Policy: no-referrer`.
 */

import { Router } from 'express';
import { z } from 'zod';
import { generateBase62, generateUuid } from '../../lib/crypto/keyGen.js';
import type { DatabaseContext } from '../database/connection.js';
import type { createAuthMiddleware } from '../middleware/auth.js';
import type { ShardedBlobStore } from '../storage/blobStore.js';
import type { FieldCipher } from '../utils/fieldEncryption.js';
import { handleRouteError, sendErr, sendOk } from '../utils/httpEnvelope.js';
import { prepareRead, prepareReadAll, prepareWrite } from '../utils/metadataGuard.js';
import { emitShareViewMilestone } from '../utils/notificationService.js';
import { streamCiphertextBlob } from './assets.js';

const ShareItemInputSchema = z.object({
  assetId: z.string().uuid(),
  shareWrappedFek: z.string().min(20).max(4096),
  shareSanitizedMeta: z.string().min(20).max(65536),
});

const CreateShareSchema = z.object({
  shareId: z.string().uuid(),
  token: z.string().regex(/^shr_[0-9A-Za-z]{28,48}$/).optional(),
  kind: z.enum(['asset', 'album']),
  targetId: z.string().uuid(),
  titlePublic: z.string().trim().max(160).default('Shared Memories'),
  includeExif: z.boolean().default(false),
  expiresInHours: z.number().int().min(1).max(87_600).nullable().optional(),
  items: z.array(ShareItemInputSchema).min(1).max(500),
});

export function createSharesRouters(
  dbCtx: DatabaseContext,
  blobStore: ShardedBlobStore,
  authMw: ReturnType<typeof createAuthMiddleware>,
  fieldCipher: FieldCipher | null,
): { ownerRouter: Router; publicRouter: Router } {
  const ownerRouter = Router();
  ownerRouter.use(authMw.requireAuth);

  // Reserve a token prior to client-side ShareKey derivation (salt = token)
  ownerRouter.post('/reserve-token', (_req, res) => {
    sendOk(res, {
      shareId: generateUuid(),
      token: `shr_${generateBase62(32)}`,
    });
  });

  ownerRouter.get('/', (req, res) => {
    const ownerUuid = req.auth!.ownerUuid;
    const rawRows = dbCtx.db
      .prepare(`
        SELECT sl.*, COUNT(si.asset_id) AS item_count
        FROM share_links sl
        LEFT JOIN share_items si ON si.share_id = sl.id
        WHERE sl.owner_uuid = ?
        GROUP BY sl.id
        ORDER BY sl.created_at DESC
      `)
      .all(ownerUuid) as Array<Record<string, unknown>>;

    const decrypted = prepareReadAll('share_links', rawRows, fieldCipher);
    sendOk(res, {
      shares: decrypted.map((r) => ({
        id: String(r.id),
        token: String(r.token),
        kind: String(r.kind),
        targetId: String(r.target_id),
        titlePublic: String(r.title_public ?? ''),
        includeExif: Boolean(r.include_exif),
        itemCount: Number(r.item_count ?? 0),
        viewCount: Number(r.view_count ?? 0),
        expiresAt: r.expires_at ? String(r.expires_at) : null,
        revokedAt: r.revoked_at ? String(r.revoked_at) : null,
        createdAt: String(r.created_at),
      })),
    });
  });

  ownerRouter.post('/', (req, res) => {
    try {
      const auth = req.auth!;
      const body = CreateShareSchema.parse(req.body);
      const token = body.token ?? `shr_${generateBase62(32)}`;
      const now = new Date();
      const createdAt = now.toISOString();
      const expiresAt = body.expiresInHours
        ? new Date(now.getTime() + body.expiresInHours * 3_600_000).toISOString()
        : null;

      // Verify every shared asset belongs to this owner
      const checkAsset = dbCtx.db.prepare('SELECT id FROM assets WHERE id = ? AND owner_uuid = ? AND trashed_at IS NULL');
      for (const item of body.items) {
        if (!checkAsset.get(item.assetId, auth.ownerUuid)) {
          sendErr(res, 404, 'NOT_FOUND', `Asset ${item.assetId} not found`);
          return;
        }
      }

      const rawLink = {
        id: body.shareId,
        token,
        owner_uuid: auth.ownerUuid,
        kind: body.kind,
        target_id: body.targetId,
        title_public: body.titlePublic,
        include_exif: body.includeExif ? 1 : 0,
        expires_at: expiresAt,
        revoked_at: null,
        view_count: 0,
        created_at: createdAt,
      };
      const guarded = prepareWrite('share_links', rawLink, fieldCipher);

      const insertTx = dbCtx.db.transaction(() => {
        dbCtx.db
          .prepare(`
            INSERT INTO share_links (
              id, token, owner_uuid, kind, target_id, title_public, include_exif, expires_at, revoked_at, view_count, created_at
            ) VALUES (
              @id, @token, @owner_uuid, @kind, @target_id, @title_public, @include_exif, @expires_at, @revoked_at, @view_count, @created_at
            )
          `)
          .run(guarded);

        const insertItem = dbCtx.db.prepare(`
          INSERT INTO share_items (share_id, asset_id, share_wrapped_fek, share_sanitized_meta)
          VALUES (?, ?, ?, ?)
        `);
        for (const item of body.items) {
          insertItem.run(body.shareId, item.assetId, item.shareWrappedFek, item.shareSanitizedMeta);
        }
      });

      insertTx();
      dbCtx.logAudit({
        ownerUuid: auth.ownerUuid,
        actorType: 'human',
        actorLabel: auth.actorLabel,
        action: 'SHARE_LINK_CREATED',
        targetId: body.shareId,
        ipAddress: req.ip,
        detail: { kind: body.kind, itemCount: body.items.length, includeExif: body.includeExif },
      });

      sendOk(
        res,
        {
          id: body.shareId,
          token,
          expiresAt,
          createdAt,
        },
        201,
      );
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  ownerRouter.delete('/:id', (req, res) => {
    const auth = req.auth!;
    const nowIso = new Date().toISOString();
    const result = dbCtx.db
      .prepare('UPDATE share_links SET revoked_at = ? WHERE id = ? AND owner_uuid = ? AND revoked_at IS NULL')
      .run(nowIso, req.params.id, auth.ownerUuid);

    if (result.changes === 0) {
      sendErr(res, 404, 'NOT_FOUND', 'Active share link not found');
      return;
    }
    dbCtx.logAudit({
      ownerUuid: auth.ownerUuid,
      actorType: 'human',
      actorLabel: auth.actorLabel,
      action: 'SHARE_LINK_REVOKED',
      targetId: req.params.id,
      ipAddress: req.ip,
    });
    sendOk(res, { revoked: true, revokedAt: nowIso });
  });

  // ── Public Zero-Knowledge Share Viewer Router (`/api/public/shares/*`) ────
  const publicRouter = Router();
  publicRouter.use((_req, res, next) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  function loadValidShareByToken(token: string): Record<string, unknown> | null {
    const raw = dbCtx.db
      .prepare('SELECT * FROM share_links WHERE token = ?')
      .get(token) as Record<string, unknown> | undefined;
    if (!raw || raw.revoked_at) return null;
    if (typeof raw.expires_at === 'string' && raw.expires_at <= new Date().toISOString()) {
      return null;
    }
    return prepareRead('share_links', raw, fieldCipher);
  }

  publicRouter.get('/:token', (req, res) => {
    const share = loadValidShareByToken(req.params.token);
    if (!share) {
      sendErr(res, 404, 'SHARE_NOT_FOUND', 'This share link does not exist, has expired, or was revoked');
      return;
    }

    const shareId = String(share.id);
    const updatedView = dbCtx.db
      .prepare('UPDATE share_links SET view_count = view_count + 1 WHERE id = ? RETURNING view_count')
      .get(shareId) as { view_count: number } | undefined;
    if (updatedView) {
      emitShareViewMilestone(dbCtx, fieldCipher, {
        ownerUuid: String(share.owner_uuid),
        shareId,
        titlePublic: String(share.title_public ?? 'Shared Memories'),
        viewCount: Number(updatedView.view_count),
      });
    }

    const items = dbCtx.db
      .prepare(`
        SELECT
          si.asset_id,
          si.share_wrapped_fek,
          si.share_sanitized_meta,
          a.media_kind,
          a.width,
          a.height,
          a.duration_ms,
          a.size_bytes,
          a.captured_at_ms,
          a.orig_blob_id,
          a.thumb_blob_id,
          a.mime_type
        FROM share_items si
        JOIN assets a ON a.id = si.asset_id
        WHERE si.share_id = ? AND a.trashed_at IS NULL
        ORDER BY a.captured_at_ms DESC
      `)
      .all(String(share.id)) as Array<Record<string, unknown>>;

    const decItems = prepareReadAll('assets', items, fieldCipher);
    sendOk(res, {
      share: {
        id: String(share.id),
        token: String(share.token),
        kind: String(share.kind),
        titlePublic: String(share.title_public ?? 'Shared Memories'),
        includeExif: Boolean(share.include_exif),
        expiresAt: share.expires_at ? String(share.expires_at) : null,
      },
      items: decItems.map((it) => ({
        assetId: String(it.asset_id),
        mediaKind: String(it.media_kind),
        width: Number(it.width),
        height: Number(it.height),
        durationMs: Number(it.duration_ms ?? 0),
        sizeBytes: Number(it.size_bytes),
        capturedAtMs: Number(it.captured_at_ms),
        mimeType: String(it.mime_type),
        origBlobId: String(it.orig_blob_id),
        thumbBlobId: String(it.thumb_blob_id),
        shareWrappedFek: String(it.share_wrapped_fek),
        shareSanitizedMeta: String(it.share_sanitized_meta),
      })),
    });
  });

  publicRouter.get('/:token/items/:assetId/:tier', (req, res) => {
    try {
      const share = loadValidShareByToken(req.params.token);
      if (!share) {
        sendErr(res, 404, 'SHARE_NOT_FOUND', 'Share link invalid or expired');
        return;
      }
      const row = dbCtx.db
        .prepare(`
          SELECT a.orig_blob_id, a.thumb_blob_id
          FROM share_items si
          JOIN assets a ON a.id = si.asset_id
          WHERE si.share_id = ? AND si.asset_id = ? AND a.trashed_at IS NULL
        `)
        .get(String(share.id), req.params.assetId) as { orig_blob_id: string; thumb_blob_id: string } | undefined;

      if (!row) {
        sendErr(res, 404, 'NOT_FOUND', 'Shared asset not found');
        return;
      }

      const tierParam = req.params.tier;
      if (tierParam !== 'thumb' && tierParam !== 'original') {
        sendErr(res, 400, 'INVALID_TIER', 'Tier must be thumb or original');
        return;
      }

      const blobTier = tierParam === 'thumb' ? 'thumbs' : 'originals';
      const blobId = tierParam === 'thumb' ? row.thumb_blob_id : row.orig_blob_id;
      streamCiphertextBlob(blobStore, blobTier, blobId, req.headers.range, res);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  return { ownerRouter, publicRouter };
}
