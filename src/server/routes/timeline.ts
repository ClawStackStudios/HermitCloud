/**
 * Chronological Timeline & Memories Routes (`/api/timeline/*`)
 *
 * Pure deterministic calendar storage (`Year -> Month -> Day`) with ZERO machine learning:
 * - `GET /api/timeline/hierarchy`: Instant nested `Year -> Month -> Day` counts for the
 *   Google Photos / Immich time scrubber and Year/Month/Day views.
 * - `GET /api/timeline/memories`: "On This Day" photos from prior calendar years.
 * - `GET /api/timeline/facets`: Layer-2 camera models, tags, and media counts for
 *   deterministic filtering and `lb-` LobsterKey curation.
 */

import { Router } from 'express';
import type { DatabaseContext } from '../database/connection.js';
import type { createAuthMiddleware } from '../middleware/auth.js';
import type { FieldCipher } from '../utils/fieldEncryption.js';
import { sendOk } from '../utils/httpEnvelope.js';
import { prepareReadAll } from '../utils/metadataGuard.js';

export interface DayBucket {
  day: number;
  count: number;
}

export interface MonthBucket {
  month: number;
  count: number;
  days: DayBucket[];
}

export interface YearBucket {
  year: number;
  count: number;
  months: MonthBucket[];
}

export function serializeAssetRow(
  row: Record<string, unknown>,
  actorType: 'human' | 'agent',
): Record<string, unknown> {
  let tags: string[] = [];
  if (typeof row.tags === 'string') {
    try {
      const parsed = JSON.parse(row.tags);
      if (Array.isArray(parsed)) tags = parsed.filter((t) => typeof t === 'string');
    } catch {
      tags = [];
    }
  }

  return {
    id: String(row.id),
    mediaKind: String(row.media_kind),
    width: Number(row.width),
    height: Number(row.height),
    durationMs: Number(row.duration_ms ?? 0),
    sizeBytes: Number(row.size_bytes),
    capturedAtMs: Number(row.captured_at_ms),
    capturedYear: Number(row.captured_year),
    capturedMonth: Number(row.captured_month),
    capturedDay: Number(row.captured_day),
    fileName: String(row.file_name),
    mimeType: String(row.mime_type),
    cameraLabel: String(row.camera_label ?? ''),
    tags,
    isFavorite: Boolean(row.is_favorite),
    archivedAt: row.archived_at ? String(row.archived_at) : null,
    trashedAt: row.trashed_at ? String(row.trashed_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    // Layer 1 Zero-Knowledge envelopes & blob IDs withheld from Layer-2 LobsterKey agents
    origBlobId: actorType === 'human' ? String(row.orig_blob_id) : null,
    thumbBlobId: actorType === 'human' ? String(row.thumb_blob_id) : null,
    wrappedFek: actorType === 'human' ? String(row.wrapped_fek) : null,
    privateExif: actorType === 'human' ? String(row.private_exif) : null,
  };
}

export function createTimelineRouter(
  dbCtx: DatabaseContext,
  authMw: ReturnType<typeof createAuthMiddleware>,
  fieldCipher: FieldCipher | null,
): Router {
  const router = Router();
  router.use(authMw.requireAuth, authMw.requirePermission('canRead'));

  router.get('/hierarchy', (req, res) => {
    const ownerUuid = req.auth!.ownerUuid;
    const rows = dbCtx.db
      .prepare(`
        SELECT captured_year AS year, captured_month AS month, captured_day AS day, COUNT(*) AS count
        FROM assets
        WHERE owner_uuid = ? AND trashed_at IS NULL AND archived_at IS NULL
        GROUP BY captured_year, captured_month, captured_day
        ORDER BY captured_year DESC, captured_month DESC, captured_day DESC
      `)
      .all(ownerUuid) as Array<{ year: number; month: number; day: number; count: number }>;

    const countsRow = dbCtx.db
      .prepare(`
        SELECT
          SUM(CASE WHEN trashed_at IS NULL AND archived_at IS NULL THEN 1 ELSE 0 END) AS libraryCount,
          SUM(CASE WHEN trashed_at IS NULL AND is_favorite = 1 THEN 1 ELSE 0 END) AS favoritesCount,
          SUM(CASE WHEN trashed_at IS NULL AND archived_at IS NOT NULL THEN 1 ELSE 0 END) AS archiveCount,
          SUM(CASE WHEN trashed_at IS NOT NULL THEN 1 ELSE 0 END) AS trashCount,
          COALESCE(SUM(size_bytes), 0) AS totalBytes
        FROM assets
        WHERE owner_uuid = ?
      `)
      .get(ownerUuid) as Record<string, number | null>;

    const yearsMap = new Map<number, YearBucket>();
    for (const r of rows) {
      let yBucket = yearsMap.get(r.year);
      if (!yBucket) {
        yBucket = { year: r.year, count: 0, months: [] };
        yearsMap.set(r.year, yBucket);
      }
      yBucket.count += r.count;

      let mBucket = yBucket.months.find((m) => m.month === r.month);
      if (!mBucket) {
        mBucket = { month: r.month, count: 0, days: [] };
        yBucket.months.push(mBucket);
      }
      mBucket.count += r.count;
      mBucket.days.push({ day: r.day, count: r.count });
    }

    sendOk(res, {
      years: Array.from(yearsMap.values()),
      summary: {
        libraryCount: Number(countsRow.libraryCount ?? 0),
        favoritesCount: Number(countsRow.favoritesCount ?? 0),
        archiveCount: Number(countsRow.archiveCount ?? 0),
        trashCount: Number(countsRow.trashCount ?? 0),
        totalBytes: Number(countsRow.totalBytes ?? 0),
      },
    });
  });

  router.get('/memories', (req, res) => {
    const auth = req.auth!;
    const now = new Date();
    const month = Number.parseInt(String(req.query.month ?? now.getMonth() + 1), 10);
    const day = Number.parseInt(String(req.query.day ?? now.getDate()), 10);
    const currentYear = Number.parseInt(String(req.query.currentYear ?? now.getFullYear()), 10);

    const rawRows = dbCtx.db
      .prepare(`
        SELECT *
        FROM assets
        WHERE owner_uuid = ?
          AND trashed_at IS NULL
          AND archived_at IS NULL
          AND captured_month = ?
          AND captured_day = ?
          AND captured_year < ?
        ORDER BY captured_year DESC, captured_at_ms ASC
        LIMIT 60
      `)
      .all(auth.ownerUuid, month, day, currentYear) as Array<Record<string, unknown>>;

    const decrypted = prepareReadAll('assets', rawRows, fieldCipher);
    sendOk(res, {
      month,
      day,
      assets: decrypted.map((r) => serializeAssetRow(r, auth.actorType)),
    });
  });

  router.get('/facets', (req, res) => {
    const auth = req.auth!;
    const rawRows = dbCtx.db
      .prepare(`
        SELECT camera_label, tags, media_kind
        FROM assets
        WHERE owner_uuid = ? AND trashed_at IS NULL AND archived_at IS NULL
      `)
      .all(auth.ownerUuid) as Array<Record<string, unknown>>;

    const decrypted = prepareReadAll('assets', rawRows, fieldCipher);
    const cameraCounts = new Map<string, number>();
    const tagCounts = new Map<string, number>();
    let imageCount = 0;
    let videoCount = 0;

    for (const r of decrypted) {
      if (r.media_kind === 'video') videoCount += 1;
      else imageCount += 1;

      const cam = String(r.camera_label ?? '').trim();
      if (cam) cameraCounts.set(cam, (cameraCounts.get(cam) ?? 0) + 1);

      if (typeof r.tags === 'string') {
        try {
          const parsed = JSON.parse(r.tags);
          if (Array.isArray(parsed)) {
            for (const t of parsed) {
              if (typeof t === 'string' && t.trim()) {
                const clean = t.trim();
                tagCounts.set(clean, (tagCounts.get(clean) ?? 0) + 1);
              }
            }
          }
        } catch {
          // Ignore malformed tag array
        }
      }
    }

    sendOk(res, {
      mediaKinds: { image: imageCount, video: videoCount },
      cameras: Array.from(cameraCounts.entries())
        .map(([camera, count]) => ({ camera, count }))
        .sort((a, b) => b.count - a.count),
      tags: Array.from(tagCounts.entries())
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => b.count - a.count),
    });
  });

  return router;
}
