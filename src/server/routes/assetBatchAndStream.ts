/**
 * Ciphertext HTTP Range Streaming & Batch/Trash Mutation Helpers (`assetBatchAndStream.ts`)
 */

import type { Request, Response } from 'express';
import { z } from 'zod';
import type { DatabaseContext } from '../database/connection.js';
import type { BlobTier, ShardedBlobStore } from '../storage/blobStore.js';
import type { FieldCipher } from '../utils/fieldEncryption.js';
import { handleRouteError, sendErr, sendOk } from '../utils/httpEnvelope.js';
import { prepareRead, prepareWrite } from '../utils/metadataGuard.js';

const BatchActionSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(500),
  action: z.enum(['favorite', 'unfavorite', 'archive', 'unarchive', 'trash', 'restore', 'addTag', 'removeTag']),
  tag: z.string().trim().min(1).max(48).optional(),
});

export function streamCiphertextBlob(
  blobStore: ShardedBlobStore,
  tier: BlobTier,
  blobId: string,
  rangeHeader: string | undefined,
  res: Response,
): void {
  const { size } = blobStore.statBlob(tier, blobId);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=86400, immutable');

  if (rangeHeader && rangeHeader.startsWith('bytes=')) {
    const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
    const start = Number.parseInt(startStr, 10);
    const end = endStr ? Number.parseInt(endStr, 10) : size - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || end >= size || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${size}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
    res.setHeader('Content-Length', String(end - start + 1));
    blobStore.createReadStream(tier, blobId, { start, end }).pipe(res);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(size));
  blobStore.createReadStream(tier, blobId).pipe(res);
}

export function handleBatchAssetMutation(
  req: Request,
  res: Response,
  dbCtx: DatabaseContext,
  fieldCipher: FieldCipher | null,
): void {
  try {
    const auth = req.auth!;
    const { ids, action, tag } = BatchActionSchema.parse(req.body);
    if (action === 'trash' && !auth.permissions.canDelete) {
      sendErr(res, 403, 'FORBIDDEN', 'Missing required permission: canDelete');
      return;
    }
    const nowIso = new Date().toISOString();
    let updated = 0;

    const batchTx = dbCtx.db.transaction(() => {
      for (const id of ids) {
        const row = dbCtx.db
          .prepare('SELECT id, tags FROM assets WHERE id = ? AND owner_uuid = ?')
          .get(id, auth.ownerUuid) as Record<string, unknown> | undefined;
        if (!row) continue;

        if (action === 'favorite' || action === 'unfavorite') {
          dbCtx.db
            .prepare('UPDATE assets SET is_favorite = ?, updated_at = ? WHERE id = ? AND owner_uuid = ?')
            .run(action === 'favorite' ? 1 : 0, nowIso, id, auth.ownerUuid);
          updated += 1;
        } else if (action === 'archive' || action === 'unarchive') {
          dbCtx.db
            .prepare('UPDATE assets SET archived_at = ?, updated_at = ? WHERE id = ? AND owner_uuid = ?')
            .run(action === 'archive' ? nowIso : null, nowIso, id, auth.ownerUuid);
          updated += 1;
        } else if (action === 'trash' || action === 'restore') {
          dbCtx.db
            .prepare('UPDATE assets SET trashed_at = ?, updated_at = ? WHERE id = ? AND owner_uuid = ?')
            .run(action === 'trash' ? nowIso : null, nowIso, id, auth.ownerUuid);
          updated += 1;
        } else if ((action === 'addTag' || action === 'removeTag') && tag) {
          const dec = prepareRead('assets', row, fieldCipher);
          let tags: string[] = [];
          try {
            tags = JSON.parse(String(dec.tags ?? '[]'));
          } catch {
            tags = [];
          }
          const nextTags =
            action === 'addTag'
              ? Array.from(new Set([...tags, tag]))
              : tags.filter((t) => t.toLowerCase() !== tag.toLowerCase());
          const guarded = prepareWrite('assets', { tags: JSON.stringify(nextTags) }, fieldCipher);
          dbCtx.db
            .prepare('UPDATE assets SET tags = ?, updated_at = ? WHERE id = ? AND owner_uuid = ?')
            .run(guarded.tags, nowIso, id, auth.ownerUuid);
          updated += 1;
        }
      }
    });

    batchTx();
    dbCtx.logAudit({
      ownerUuid: auth.ownerUuid,
      actorType: auth.actorType,
      actorLabel: auth.actorLabel,
      action: `ASSETS_BATCH_${action.toUpperCase()}`,
      ipAddress: req.ip,
      detail: { count: updated },
    });

    sendOk(res, { updated });
  } catch (err) {
    handleRouteError(res, err);
  }
}

export function handleEmptyTrash(
  req: Request,
  res: Response,
  dbCtx: DatabaseContext,
  blobStore: ShardedBlobStore,
): void {
  const auth = req.auth!;
  const trashed = dbCtx.db
    .prepare('SELECT id, orig_blob_id, thumb_blob_id FROM assets WHERE owner_uuid = ? AND trashed_at IS NOT NULL')
    .all(auth.ownerUuid) as Array<{ id: string; orig_blob_id: string; thumb_blob_id: string }>;

  // Delete SQLite rows BEFORE unlinking blobs (Rung 16 crash-safety invariant)
  dbCtx.db.prepare('DELETE FROM assets WHERE owner_uuid = ? AND trashed_at IS NOT NULL').run(auth.ownerUuid);

  for (const item of trashed) {
    blobStore.deleteBlobIfExists('thumbs', item.thumb_blob_id);
    blobStore.deleteBlobIfExists('originals', item.orig_blob_id);
  }

  dbCtx.logAudit({
    ownerUuid: auth.ownerUuid,
    actorType: 'human',
    actorLabel: auth.actorLabel,
    action: 'TRASH_EMPTIED',
    ipAddress: req.ip,
    detail: { purgedCount: trashed.length },
  });

  sendOk(res, { purgedCount: trashed.length });
}
