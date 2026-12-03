import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth.middleware';

const router: Router = Router();

router.use(authenticate);

// GET /tasks/:taskId/activity - Fetch audit trail for a task (including deleted tasks)
router.get('/:taskId/activity', async (req: Request, res: Response) => {
  const taskId = req.params['taskId']!;
  const userId = req.user!.id;

  try {
    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: { id: true, workspaceId: true },
    });

    let workspaceId = task?.workspaceId;

    if (!workspaceId) {
      const existingLog = await prisma.activityLog.findFirst({
        where: {
          OR: [{ taskId }, { entityType: 'Task', entityId: taskId }],
        },
        select: { workspaceId: true },
      });
      workspaceId = existingLog?.workspaceId;
    }

    if (!workspaceId) {
      return res.status(404).json({ error: 'Task not found' });
    }

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
      select: { id: true },
    });

    if (!membership) {
      return res.status(403).json({ error: 'Access denied: not a member of this workspace' });
    }

    const activity = await prisma.activityLog.findMany({
      where: {
        workspaceId,
        OR: [{ taskId }, { entityType: 'Task', entityId: taskId }],
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    return res.json({ activity });
  } catch (error) {
    console.error('Error fetching task activity:', error);
    return res.status(500).json({ error: 'Internal server error fetching task activity' });
  }
});

export default router;
