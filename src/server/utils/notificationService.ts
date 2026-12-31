/**
 * Human-Sovereign Notifications Service (`notificationService.ts`)
 *
 * - Seals `title`, `message`, and `metadata_json` via `MetadataGuard` (`HC-META`).
 * - Uses an internal `dedupe_key` (never serialized on the wire) with `INSERT OR IGNORE`
 *   so share milestones, quota warnings, and 24h login coalescing are atomic and O(1).
 * - Non-throwing boundary: a notification error can never break caller routes.
 * - Automatically prunes read alerts older than 90 days and caps each owner at 200 rows.
 */

import { generateUuid } from '../../lib/crypto/keyGen.js';
import type { DatabaseContext } from '../database/connection.js';
import type { FieldCipher } from './fieldEncryption.js';
import { prepareWrite } from './metadataGuard.js';

export type NotificationCategory = 'share' | 'security' | 'system';

export type NotificationKind =
  | 'SHARE_VIEW_MILESTONE'
  | 'TRASH_AUTO_PURGED'
  | 'STORAGE_QUOTA_WARNING'
  | 'QUOTA_UPDATED'
  | 'NEW_SESSION_LOGIN';

export type NotificationTargetType =
  | 'share'
  | 'trash'
  | 'settings_profile'
  | 'settings_security'
  | null;

export interface NotificationRecord {
  id: string;
  kind: NotificationKind;
  category: NotificationCategory;
  title: string;
  message: string;
  targetType: NotificationTargetType;
  targetId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface EmitNotificationInput {
  ownerUuid: string;
  kind: NotificationKind;
  category: NotificationCategory;
  title: string;
  message: string;
  targetType?: NotificationTargetType;
  targetId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
  dedupeKey?: string | null;
  createdAt?: string;
}

export const SHARE_VIEW_MILESTONES = new Set([1, 5, 10, 25, 100, 500]);
const MAX_NOTIFICATIONS_PER_OWNER = 200;
const READ_RETENTION_DAYS = 90;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function formatBytesHuman(bytes: number): string {
  if (bytes >= 1024 ** 4) return `${(bytes / 1024 ** 4).toFixed(1)} TB`;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(0, Math.round(bytes / 1024))} KB`;
}

function isoWeekBucket(now: Date): string {
  const utc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / MS_PER_DAY + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function serializeNotificationRow(row: Record<string, unknown>): NotificationRecord {
  return {
    id: String(row.id),
    kind: String(row.kind) as NotificationKind,
    category: String(row.category) as NotificationCategory,
    title: String(row.title),
    message: String(row.message),
    targetType: (row.target_type ? String(row.target_type) : null) as NotificationTargetType,
    targetId: row.target_id ? String(row.target_id) : null,
    readAt: row.read_at ? String(row.read_at) : null,
    createdAt: String(row.created_at),
  };
}

function pruneOwnerNotifications(dbCtx: DatabaseContext, ownerUuid: string, nowMs: number): void {
  const readCutoffIso = new Date(nowMs - READ_RETENTION_DAYS * MS_PER_DAY).toISOString();
  dbCtx.db
    .prepare('DELETE FROM notifications WHERE owner_uuid = ? AND read_at IS NOT NULL AND read_at < ?')
    .run(ownerUuid, readCutoffIso);

  const countRow = dbCtx.db
    .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE owner_uuid = ?')
    .get(ownerUuid) as { cnt: number };
  const excess = countRow.cnt - MAX_NOTIFICATIONS_PER_OWNER;
  if (excess <= 0) return;

  dbCtx.db
    .prepare(
      `DELETE FROM notifications
       WHERE id IN (
         SELECT id FROM notifications
         WHERE owner_uuid = ?
         ORDER BY CASE WHEN read_at IS NOT NULL THEN 0 ELSE 1 END, created_at ASC
         LIMIT ?
       )`,
    )
    .run(ownerUuid, excess);
}

export function emitNotification(
  dbCtx: DatabaseContext,
  fieldCipher: FieldCipher | null,
  input: EmitNotificationInput,
): boolean {
  try {
    const nowIso = input.createdAt ?? new Date().toISOString();
    const rawRow = {
      id: generateUuid(),
      owner_uuid: input.ownerUuid,
      kind: input.kind,
      category: input.category,
      title: input.title,
      message: input.message,
      target_type: input.targetType ?? null,
      target_id: input.targetId ?? null,
      metadata_json: JSON.stringify(input.metadata ?? {}),
      dedupe_key: input.dedupeKey ?? null,
      read_at: null,
      created_at: nowIso,
    };
    const guarded = prepareWrite('notifications', rawRow, fieldCipher);

    const res = dbCtx.db
      .prepare(
        `INSERT OR IGNORE INTO notifications (
          id, owner_uuid, kind, category, title, message,
          target_type, target_id, metadata_json, dedupe_key, read_at, created_at
        ) VALUES (
          @id, @owner_uuid, @kind, @category, @title, @message,
          @target_type, @target_id, @metadata_json, @dedupe_key, @read_at, @created_at
        )`,
      )
      .run(guarded);

    if (res.changes === 0) return false;
    pruneOwnerNotifications(dbCtx, input.ownerUuid, Date.parse(nowIso) || Date.now());
    return true;
  } catch (err) {
    console.error(`[Notifications] Failed to emit ${input.kind}:`, err);
    return false;
  }
}

export function emitShareViewMilestone(
  dbCtx: DatabaseContext,
  fieldCipher: FieldCipher | null,
  opts: { ownerUuid: string; shareId: string; titlePublic: string; viewCount: number },
): boolean {
  if (!SHARE_VIEW_MILESTONES.has(opts.viewCount)) return false;
  const label = opts.titlePublic.trim() || 'Shared Memories';
  const noun = opts.viewCount === 1 ? 'view' : 'views';
  return emitNotification(dbCtx, fieldCipher, {
    ownerUuid: opts.ownerUuid,
    kind: 'SHARE_VIEW_MILESTONE',
    category: 'share',
    title: `Share Link Reached ${opts.viewCount} ${noun}`,
    message: `"${label}" has been viewed ${opts.viewCount} ${opts.viewCount === 1 ? 'time' : 'times'}.`,
    targetType: 'share',
    targetId: opts.shareId,
    metadata: { shareId: opts.shareId, viewCount: opts.viewCount },
    dedupeKey: `share_ms:${opts.shareId}:${opts.viewCount}`,
  });
}

export function emitTrashAutoPurged(
  dbCtx: DatabaseContext,
  fieldCipher: FieldCipher | null,
  opts: { ownerUuid: string; purgedCount: number; retentionDays: number },
): boolean {
  if (opts.purgedCount <= 0) return false;
  const noun = opts.purgedCount === 1 ? 'item' : 'items';
  return emitNotification(dbCtx, fieldCipher, {
    ownerUuid: opts.ownerUuid,
    kind: 'TRASH_AUTO_PURGED',
    category: 'system',
    title: `${opts.purgedCount} Expired Trash ${noun} Purged`,
    message: `Cloud Trash automatically purged ${opts.purgedCount} ${noun} older than ${opts.retentionDays} days.`,
    targetType: 'trash',
    targetId: null,
    metadata: { purgedCount: opts.purgedCount, retentionDays: opts.retentionDays },
  });
}

export function emitQuotaWarningIfCrossed(
  dbCtx: DatabaseContext,
  fieldCipher: FieldCipher | null,
  opts: { ownerUuid: string; usedBytes: number; quotaBytes: number; now?: Date },
): boolean {
  if (opts.quotaBytes <= 0) return false;
  const ratio = opts.usedBytes / opts.quotaBytes;
  const threshold = ratio >= 0.95 ? 95 : ratio >= 0.8 ? 80 : 0;
  if (threshold === 0) return false;

  const week = isoWeekBucket(opts.now ?? new Date());
  return emitNotification(dbCtx, fieldCipher, {
    ownerUuid: opts.ownerUuid,
    kind: 'STORAGE_QUOTA_WARNING',
    category: 'system',
    title: `Storage ${threshold}% Full`,
    message: `Your vault is using ${formatBytesHuman(opts.usedBytes)} of ${formatBytesHuman(opts.quotaBytes)}.`,
    targetType: 'settings_profile',
    targetId: null,
    metadata: { threshold, usedBytes: opts.usedBytes, quotaBytes: opts.quotaBytes },
    dedupeKey: `quota_warn:${threshold}:${week}`,
  });
}

export function emitQuotaUpdated(
  dbCtx: DatabaseContext,
  fieldCipher: FieldCipher | null,
  opts: { ownerUuid: string; previousQuotaBytes: number; newQuotaBytes: number },
): boolean {
  return emitNotification(dbCtx, fieldCipher, {
    ownerUuid: opts.ownerUuid,
    kind: 'QUOTA_UPDATED',
    category: 'system',
    title: 'Storage Quota Updated',
    message: `Your vault quota was changed from ${formatBytesHuman(opts.previousQuotaBytes)} to ${formatBytesHuman(opts.newQuotaBytes)}.`,
    targetType: 'settings_profile',
    targetId: null,
    metadata: { previousQuotaBytes: opts.previousQuotaBytes, newQuotaBytes: opts.newQuotaBytes },
  });
}

export function emitNewSessionLogin(
  dbCtx: DatabaseContext,
  fieldCipher: FieldCipher | null,
  opts: { ownerUuid: string; now?: Date },
): boolean {
  const now = opts.now ?? new Date();
  const cutoffIso = new Date(now.getTime() - MS_PER_DAY).toISOString();
  const existingUnread = dbCtx.db
    .prepare(
      `SELECT 1 FROM notifications
       WHERE owner_uuid = ? AND kind = 'NEW_SESSION_LOGIN' AND read_at IS NULL AND created_at >= ?
       LIMIT 1`,
    )
    .get(opts.ownerUuid, cutoffIso);
  if (existingUnread) return false;

  return emitNotification(dbCtx, fieldCipher, {
    ownerUuid: opts.ownerUuid,
    kind: 'NEW_SESSION_LOGIN',
    category: 'security',
    title: 'New Session Sign-In',
    message: 'A new human ClawKey session signed in to your vault.',
    targetType: 'settings_security',
    targetId: null,
    metadata: {},
    createdAt: now.toISOString(),
  });
}
