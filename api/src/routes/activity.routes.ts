import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { forbidden, notFound } from '../lib/errors';
import { authenticate } from '../middleware/auth.middleware';
import { ACTIVITY_INCLUDE } from '../services/activity.service';
import { param } from '../lib/params';

const router: Router = Router();
router.use(authenticate);

/** GET /tasks/:taskId/activity — audit trail for a task, still readable after deletion. */
router.get('/:taskId/activity', async (req, res) => {
  const taskId = param(req, 'taskId');
  const userId = req.user!.id;

  const task = await prisma.task.findUnique({ where: { id: taskId }, select: { workspaceId: true } });
  let workspaceId = task?.workspaceId;

  if (!workspaceId) {
    const log = await prisma.activityLog.findFirst({
      where: { OR: [{ taskId }, { entityType: 'Task', entityId: taskId }] },
      select: { workspaceId: true },
    });
    workspaceId = log?.workspaceId;
  }
  if (!workspaceId) throw notFound('Task not found');

  const membership = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { id: true },
  });
  if (!membership) throw forbidden('Access denied: not a member of this workspace');

  const activity = await prisma.activityLog.findMany({
    where: {
      workspaceId,
      OR: [{ taskId }, { entityType: 'Task', entityId: taskId }],
      action: { startsWith: 'task.' },
    },
    include: ACTIVITY_INCLUDE,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  res.json({ activity });
});

export default router;
