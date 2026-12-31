/**
 * Human-Sovereign Notifications Routes (`/api/notifications/*`)
 *
 * Strictly gated by `authMw.requireAuth` and `WHERE owner_uuid = ?`.
 * Cross-tenant ID probes always return `404 Not Found`.
 */

import { Router } from 'express';
import type { DatabaseContext } from '../database/connection.js';
import type { createAuthMiddleware } from '../middleware/auth.js';
import type { FieldCipher } from '../utils/fieldEncryption.js';
import { sendErr, sendOk } from '../utils/httpEnvelope.js';
import { prepareReadAll } from '../utils/metadataGuard.js';
import { serializeNotificationRow } from '../utils/notificationService.js';

function clampLimit(raw: unknown): number {
  const parsed = Number.parseInt(String(raw ?? '50'), 10);
  if (Number.isNaN(parsed)) return 50;
  return Math.min(200, Math.max(1, parsed));
}

export function createNotificationsRouter(
  dbCtx: DatabaseContext,
  authMw: ReturnType<typeof createAuthMiddleware>,
  fieldCipher: FieldCipher | null,
): Router {
  const router = Router();
  router.use(authMw.requireAuth);

  const countUnreadStmt = dbCtx.db.prepare(
    'SELECT COUNT(*) AS cnt FROM notifications WHERE owner_uuid = ? AND read_at IS NULL',
  );

  router.get('/', (req, res) => {
    const ownerUuid = req.auth!.ownerUuid;
    const limit = clampLimit(req.query.limit);
    const unreadOnly = String(req.query.unreadOnly ?? '').toLowerCase() === 'true';

    const sql = unreadOnly
      ? `SELECT * FROM notifications WHERE owner_uuid = ? AND read_at IS NULL ORDER BY created_at DESC LIMIT ?`
      : `SELECT * FROM notifications WHERE owner_uuid = ? ORDER BY created_at DESC LIMIT ?`;

    const rawRows = dbCtx.db.prepare(sql).all(ownerUuid, limit) as Array<Record<string, unknown>>;
    const decrypted = prepareReadAll('notifications', rawRows, fieldCipher);
    const unreadCount = (countUnreadStmt.get(ownerUuid) as { cnt: number }).cnt;

    sendOk(res, {
      items: decrypted.map(serializeNotificationRow),
      unreadCount,
    });
  });

  router.get('/unread-count', (req, res) => {
    const unreadCount = (countUnreadStmt.get(req.auth!.ownerUuid) as { cnt: number }).cnt;
    sendOk(res, { unreadCount });
  });

  router.post('/read-all', (req, res) => {
    const nowIso = new Date().toISOString();
    const result = dbCtx.db
      .prepare('UPDATE notifications SET read_at = ? WHERE owner_uuid = ? AND read_at IS NULL')
      .run(nowIso, req.auth!.ownerUuid);
    sendOk(res, { markedCount: result.changes });
  });

  router.post('/:id/read', (req, res) => {
    const ownerUuid = req.auth!.ownerUuid;
    const id = String(req.params.id);
    const existing = dbCtx.db
      .prepare('SELECT id, read_at FROM notifications WHERE id = ? AND owner_uuid = ?')
      .get(id, ownerUuid) as { id: string; read_at: string | null } | undefined;

    if (!existing) {
      sendErr(res, 404, 'NOT_FOUND', 'Notification not found');
      return;
    }

    const readAt = existing.read_at ?? new Date().toISOString();
    if (!existing.read_at) {
      dbCtx.db
        .prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND owner_uuid = ?')
        .run(readAt, id, ownerUuid);
    }
    sendOk(res, { id, readAt });
  });

  router.delete('/', (req, res) => {
    const result = dbCtx.db
      .prepare('DELETE FROM notifications WHERE owner_uuid = ?')
      .run(req.auth!.ownerUuid);
    sendOk(res, { deletedCount: result.changes });
  });

  router.delete('/:id', (req, res) => {
    const result = dbCtx.db
      .prepare('DELETE FROM notifications WHERE id = ? AND owner_uuid = ?')
      .run(String(req.params.id), req.auth!.ownerUuid);

    if (result.changes === 0) {
      sendErr(res, 404, 'NOT_FOUND', 'Notification not found');
      return;
    }
    sendOk(res, { deleted: true });
  });

  return router;
}
