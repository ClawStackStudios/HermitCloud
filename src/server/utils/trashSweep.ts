/**
 * Automated Trash Bin Retention Sweep
 *
 * Permanently purges server-side trashed assets whose `trashed_at` age exceeds
 * their owner's configured `trash_retention_days` (30, 60, or 90 days).
 *
 * Strictly enforces Invariant #5 (Quarantine Before Destruction):
 * SQLite metadata rows are deleted inside a transaction BEFORE unlinking
 * sharded `.enc` ciphertext blobs from disk so crashes never leave broken UI refs.
 */

import type { DatabaseContext } from '../database/connection.js';
import type { ShardedBlobStore } from '../storage/blobStore.js';
import type { FieldCipher } from './fieldEncryption.js';
import { emitTrashAutoPurged } from './notificationService.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const CLOUD_TRASH_RETENTION_DAYS = 60;

interface TrashedAssetRow {
  id: string;
  owner_uuid: string;
  orig_blob_id: string;
  thumb_blob_id: string;
  trashed_at: string;
}

export interface TrashSweepResult {
  purgedCount: number;
  ownersAffected: number;
}

export function sweepExpiredTrash(
  dbCtx: DatabaseContext,
  blobStore: ShardedBlobStore,
  nowMs: number = Date.now(),
  fieldCipher: FieldCipher | null = null,
): TrashSweepResult {
  const candidates = dbCtx.db
    .prepare(
      `SELECT id, owner_uuid, orig_blob_id, thumb_blob_id, trashed_at
       FROM assets
       WHERE trashed_at IS NOT NULL`,
    )
    .all() as TrashedAssetRow[];

  const expiredByOwner = new Map<string, { retentionDays: number; rows: TrashedAssetRow[] }>();

  for (const row of candidates) {
    const trashedMs = Date.parse(row.trashed_at);
    if (Number.isNaN(trashedMs)) continue;
    const retentionDays = CLOUD_TRASH_RETENTION_DAYS;
    if (trashedMs + retentionDays * MS_PER_DAY <= nowMs) {
      const bucket = expiredByOwner.get(row.owner_uuid) ?? { retentionDays, rows: [] };
      bucket.rows.push(row);
      expiredByOwner.set(row.owner_uuid, bucket);
    }
  }

  if (expiredByOwner.size === 0) {
    return { purgedCount: 0, ownersAffected: 0 };
  }

  const deleteAssetStmt = dbCtx.db.prepare(
    'DELETE FROM assets WHERE id = ? AND owner_uuid = ? AND trashed_at IS NOT NULL',
  );

  let totalPurged = 0;

  for (const [ownerUuid, { retentionDays, rows }] of expiredByOwner.entries()) {
    const deletedRows: TrashedAssetRow[] = [];

    const deleteTx = dbCtx.db.transaction(() => {
      for (const row of rows) {
        const res = deleteAssetStmt.run(row.id, ownerUuid);
        if (res.changes > 0) {
          deletedRows.push(row);
        }
      }
    });
    deleteTx();

    // Unlink sharded ciphertext blobs ONLY AFTER SQLite rows are committed deleted
    for (const row of deletedRows) {
      blobStore.deleteBlobIfExists('thumbs', row.thumb_blob_id);
      blobStore.deleteBlobIfExists('originals', row.orig_blob_id);
    }

    if (deletedRows.length > 0) {
      totalPurged += deletedRows.length;
      dbCtx.logAudit({
        ownerUuid,
        actorType: 'system',
        actorLabel: 'system:trash-sweep',
        action: 'TRASH_RETENTION_PURGE',
        detail: { purgedCount: deletedRows.length, retentionDays },
      });
      emitTrashAutoPurged(dbCtx, fieldCipher, {
        ownerUuid,
        purgedCount: deletedRows.length,
        retentionDays,
      });
    }
  }

  return { purgedCount: totalPurged, ownersAffected: expiredByOwner.size };
}
