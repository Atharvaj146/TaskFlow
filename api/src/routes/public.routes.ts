import { Router, Request, Response } from 'express';
import { NotificationType, Prisma, Role, TaskStatus } from '@prisma/client';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { anonHash, randomToken } from '../lib/crypto';
import { notFound } from '../lib/errors';
import { feedbackLimiter, voteLimiter } from '../middleware/rateLimit';
import { parse } from '../middleware/validate';
import { notify } from '../services/notification.service';
import { emitToWorkspace } from '../socket/io';
import { param } from '../lib/params';

/**
 * Unauthenticated, read-mostly endpoints behind a project's public roadmap.
 * Only tasks explicitly marked public are exposed, and never assignee details.
 */
const router: Router = Router();

const VOTER_COOKIE = 'tf_voter';

async function loadPublicProject(slug: string) {
  const project = await prisma.project.findFirst({
    where: { publicSlug: slug, isPublic: true },
    select: {
      id: true,
      name: true,
      description: true,
      key: true,
      acceptFeedback: true,
      workspaceId: true,
      ownerId: true,
      updatedAt: true,
      workspace: { select: { name: true } },
    },
  });
  if (!project) throw notFound('Roadmap not found');
  return project;
}

/** Anonymous, stable visitor id (cookie) → salted hash. One vote per visitor per item. */
function voterHash(req: Request, res: Response): string {
  let id: unknown = req.cookies?.[VOTER_COOKIE];
  if (typeof id !== 'string' || id.length < 16) {
    id = randomToken(16);
    res.cookie(VOTER_COOKIE, id, {
      httpOnly: true,
      secure: env.isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: 365 * 24 * 60 * 60 * 1000,
    });
  }
  return anonHash(`voter:${id as string}`);
}

router.get('/roadmaps/:slug', async (req, res) => {
  const project = await loadPublicProject(param(req, 'slug'));
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

  const tasks = await prisma.task.findMany({
    where: {
      projectId: project.id,
      isPublic: true,
      OR: [{ status: { not: TaskStatus.DONE } }, { completedAt: { gte: ninetyDaysAgo } }],
    },
    select: {
      id: true,
      number: true,
      title: true,
      description: true,
      status: true,
      completedAt: true,
      updatedAt: true,
      labels: { select: { label: { select: { id: true, name: true, color: true } } } },
      _count: { select: { votes: true } },
    },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    take: 300,
  });

  const items = tasks.map((t) => ({
    id: t.id,
    key: `${project.key}-${t.number}`,
    title: t.title,
    description: t.description ? t.description.slice(0, 400) : null,
    status: t.status,
    completedAt: t.completedAt,
    updatedAt: t.updatedAt,
    labels: t.labels.map((l) => l.label),
    votes: t._count.votes,
  }));

  const byVotes = (a: { votes: number }, b: { votes: number }) => b.votes - a.votes;

  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30, stale-while-revalidate=60');
  res.json({
    roadmap: {
      name: project.name,
      description: project.description,
      workspaceName: project.workspace.name,
      acceptFeedback: project.acceptFeedback,
      updatedAt: project.updatedAt,
    },
    columns: {
      planned: items.filter((i) => i.status === TaskStatus.TODO).sort(byVotes),
      inProgress: items.filter((i) => i.status === TaskStatus.IN_PROGRESS || i.status === TaskStatus.IN_REVIEW).sort(byVotes),
      shipped: items
        .filter((i) => i.status === TaskStatus.DONE)
        .sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0)),
    },
  });
});

router.get('/roadmaps/:slug/my-votes', async (req, res) => {
  const project = await loadPublicProject(param(req, 'slug'));
  const votes = await prisma.roadmapVote.findMany({
    where: { voterHash: voterHash(req, res), task: { projectId: project.id } },
    select: { taskId: true },
  });
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ taskIds: votes.map((v) => v.taskId) });
});

async function publicTask(projectId: string, taskId: string) {
  const task = await prisma.task.findFirst({ where: { id: taskId, projectId, isPublic: true }, select: { id: true } });
  if (!task) throw notFound('Item not found');
  return task;
}

router.post('/roadmaps/:slug/tasks/:taskId/vote', voteLimiter, async (req, res) => {
  const project = await loadPublicProject(param(req, 'slug'));
  const task = await publicTask(project.id, param(req, 'taskId'));
  try {
    await prisma.roadmapVote.create({ data: { taskId: task.id, voterHash: voterHash(req, res) } });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
  }
  res.json({ votes: await prisma.roadmapVote.count({ where: { taskId: task.id } }), voted: true });
});

router.delete('/roadmaps/:slug/tasks/:taskId/vote', voteLimiter, async (req, res) => {
  const project = await loadPublicProject(param(req, 'slug'));
  const task = await publicTask(project.id, param(req, 'taskId'));
  await prisma.roadmapVote.deleteMany({ where: { taskId: task.id, voterHash: voterHash(req, res) } });
  res.json({ votes: await prisma.roadmapVote.count({ where: { taskId: task.id } }), voted: false });
});

const feedbackSchema = z.object({
  title: z.string().trim().min(3, 'Please add a short title').max(140),
  body: z.string().trim().max(2000).optional(),
  name: z.string().trim().max(60).optional(),
  /** Honeypot: hidden in the form; bots fill it, humans don't. */
  website: z.string().max(200).optional(),
});

router.post('/roadmaps/:slug/feedback', feedbackLimiter, async (req, res) => {
  const input = parse(feedbackSchema, req.body);
  const project = await loadPublicProject(param(req, 'slug'));
  if (!project.acceptFeedback) throw notFound('This roadmap is not accepting feedback');

  // Pretend success to bots so they don't adapt.
  if (input.website) return res.status(201).json({ ok: true });

  const feedback = await prisma.feedbackItem.create({
    data: {
      projectId: project.id,
      title: input.title,
      body: input.body || null,
      authorName: input.name || null,
      sourceHash: anonHash(`ip:${req.ip ?? 'unknown'}`),
    },
    select: { id: true, title: true, body: true, authorName: true, status: true, createdAt: true, taskId: true },
  });

  emitToWorkspace(project.workspaceId, 'feedback:created', { workspaceId: project.workspaceId, projectId: project.id, feedback });

  const admins = await prisma.workspaceMember.findMany({
    where: { workspaceId: project.workspaceId, role: Role.ADMIN },
    select: { userId: true },
  });
  const recipients = new Set([project.ownerId, ...admins.map((a) => a.userId)]);
  await notify(
    [...recipients].map((userId) => ({
      userId,
      workspaceId: project.workspaceId,
      type: NotificationType.FEEDBACK,
      actorId: null,
      data: { projectId: project.id, projectName: project.name, excerpt: input.title },
    }))
  );

  return res.status(201).json({ ok: true });
});

export default router;
