import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { notFound } from '../lib/errors';
import { ALL_ROLES, requireWorkspaceRole } from '../middleware/workspace.middleware';
import { parse } from '../middleware/validate';
import { getInsights } from '../services/analytics.service';
import { countByStatus, loadProjectEvents, replay } from '../services/timeline.service';
import { param } from '../lib/params';

const router: Router = Router({ mergeParams: true });

router.use(requireWorkspaceRole(ALL_ROLES), async (req, _res, next) => {
  const project = await prisma.project.findFirst({
    where: { id: param(req, 'projectId'), workspaceId: param(req, 'workspaceId') },
    select: { id: true },
  });
  if (!project) return next(notFound('Project not found in this workspace'));
  return next();
});

const daysQuery = z.object({ days: z.coerce.number().int().min(7).max(180).default(30) });

/** Cycle/lead time, time-in-status, throughput, cumulative flow and workload. */
router.get('/', async (req, res) => {
  const { days } = parse(daysQuery, req.query);
  res.json(await getInsights(param(req, 'projectId'), days));
});

/**
 * Compact event stream for the time-travel slider. The browser replays it
 * locally, so scrubbing is instant (no request per slider tick).
 */
router.get('/history', async (req, res) => {
  const projectId = param(req, 'projectId');
  const [{ events, truncated }, project, actors] = await Promise.all([
    loadProjectEvents(projectId),
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { createdAt: true, key: true } }),
    prisma.activityLog.findMany({
      where: { projectId, userId: { not: null } },
      distinct: ['userId'],
      select: { user: { select: { id: true, name: true, avatarUrl: true } } },
    }),
  ]);

  res.json({
    projectKey: project.key,
    start: (events[0]?.at ?? project.createdAt).toISOString(),
    end: new Date().toISOString(),
    truncated,
    users: actors.map((a) => a.user).filter(Boolean),
    events: events.map((e) => ({
      id: e.id,
      taskId: e.taskId,
      action: e.action,
      at: e.at.toISOString(),
      actorId: e.actorId ?? null,
      metadata: e.metadata,
    })),
  });
});

const snapshotQuery = z.object({
  at: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date')
    .transform((v) => new Date(v)),
});

/** Server-side replay: the board exactly as it was at `?at=<ISO date>`. */
router.get('/snapshot', async (req, res) => {
  const { at } = parse(snapshotQuery, req.query);
  const { events } = await loadProjectEvents(param(req, 'projectId'));
  const state = replay(events, at);
  res.json({ at: at.toISOString(), counts: countByStatus(state), tasks: [...state.values()] });
});

export default router;
