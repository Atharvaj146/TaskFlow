import { NotificationType, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { emitToUser } from '../socket/io';

export interface NotificationInput {
  userId: string;
  workspaceId: string;
  type: NotificationType;
  actorId: string | null;
  taskId?: string | null;
  data: Prisma.InputJsonObject;
}

export const NOTIFICATION_SELECT = {
  id: true,
  type: true,
  workspaceId: true,
  taskId: true,
  data: true,
  readAt: true,
  createdAt: true,
  actorId: true,
} as const;

/**
 * Fan out notifications after the main write has committed. Notifications are
 * best-effort: a failure here is logged but never fails the user's request.
 * Never notifies the actor about their own action, and de-duplicates recipients.
 */
export async function notify(items: NotificationInput[]): Promise<void> {
  const seen = new Set<string>();
  const unique = items.filter((n) => {
    if (n.actorId && n.userId === n.actorId) return false;
    const k = `${n.userId}:${n.type}:${n.taskId ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const actorIds = [...new Set(unique.map((n) => n.actorId).filter((id): id is string => Boolean(id)))];
  const actors = actorIds.length
    ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, avatarUrl: true } }).catch(() => [])
    : [];
  const actorById = new Map(actors.map((a) => [a.id, a]));

  for (const item of unique) {
    try {
      const notification = await prisma.notification.create({
        data: {
          userId: item.userId,
          workspaceId: item.workspaceId,
          type: item.type,
          actorId: item.actorId,
          taskId: item.taskId ?? null,
          data: item.data,
        },
        select: NOTIFICATION_SELECT,
      });
      const actor = notification.actorId ? (actorById.get(notification.actorId) ?? null) : null;
      emitToUser(item.userId, 'notification:new', { notification: { ...notification, actor } });
    } catch (err) {
      logger.error({ err, userId: item.userId }, 'failed to create notification');
    }
  }
}
