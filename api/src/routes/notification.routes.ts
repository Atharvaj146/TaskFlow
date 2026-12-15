import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth.middleware';
import { parse } from '../middleware/validate';
import { NOTIFICATION_SELECT } from '../services/notification.service';

const router: Router = Router();
router.use(authenticate);

const listQuery = z.object({
  unread: z.enum(['true', 'false']).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

router.get('/', async (req, res) => {
  const { unread, cursor, limit } = parse(listQuery, req.query);
  const userId = req.user!.id;

  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId, ...(unread === 'true' ? { readAt: null } : {}) },
      select: NOTIFICATION_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ]);

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;

  // Attach actor names in one query instead of a join per row.
  const actorIds = [...new Set(items.map((n) => n.actorId).filter((id): id is string => Boolean(id)))];
  const actors = actorIds.length
    ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, avatarUrl: true } })
    : [];
  const byId = new Map(actors.map((a) => [a.id, a]));

  res.json({
    notifications: items.map((n) => ({ ...n, actor: n.actorId ? (byId.get(n.actorId) ?? null) : null })),
    unreadCount,
    pagination: { hasMore, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null },
  });
});

const readSchema = z.object({ ids: z.array(z.string()).max(100).optional() });

/** Mark specific notifications (or all, when `ids` is omitted) as read. */
router.post('/read', async (req, res) => {
  const { ids } = parse(readSchema, req.body);
  const { count } = await prisma.notification.updateMany({
    where: { userId: req.user!.id, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
    data: { readAt: new Date() },
  });
  res.json({ updated: count });
});

export default router;
