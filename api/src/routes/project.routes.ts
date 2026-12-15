import { Router, Request } from 'express';
import { FeedbackStatus, Prisma, Role } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { conflict, forbidden, notFound } from '../lib/errors';
import { USER_PUBLIC_SELECT } from '../lib/serialize';
import { ALL_ROLES, EDITOR_ROLES, requireWorkspaceRole } from '../middleware/workspace.middleware';
import { parse } from '../middleware/validate';
import { createProjectSchema, roadmapSettingsSchema, updateProjectSchema } from '../schemas/project.schema';
import { logActivity } from '../services/activity.service';
import { createTask } from '../services/task.service';
import { emitToWorkspace } from '../socket/io';
import taskRoutes from './task.routes';
import insightsRoutes from './insights.routes';
import githubRoutes from './github.routes';
import { param } from '../lib/params';

const router: Router = Router({ mergeParams: true });

export const PROJECT_INCLUDE = {
  owner: { select: USER_PUBLIC_SELECT },
  github: { select: { repoFullName: true } },
  _count: { select: { tasks: true, feedback: { where: { status: FeedbackStatus.NEW } } } },
} satisfies Prisma.ProjectInclude;

router.use('/:projectId/tasks', taskRoutes);
router.use('/:projectId/insights', insightsRoutes);
router.use('/:projectId/github', githubRoutes);

/** "Website Redesign" → WEBS, de-duplicated inside the workspace (WEBS2, WEBS3…). */
async function uniqueProjectKey(workspaceId: string, name: string, requested?: string): Promise<string> {
  if (requested) {
    const taken = await prisma.project.findFirst({ where: { workspaceId, key: requested }, select: { id: true } });
    if (taken) throw conflict(`Key "${requested}" is already used by another project in this workspace`);
    return requested;
  }
  const letters = name.replace(/[^A-Za-z]/g, '').toUpperCase();
  const base = letters.length >= 2 ? letters.slice(0, 4) : 'PRJ';
  const existing = new Set(
    (
      await prisma.project.findMany({ where: { workspaceId, key: { startsWith: base } }, select: { key: true } })
    ).map((p) => p.key)
  );
  if (!existing.has(base)) return base;
  for (let i = 2; i < 100; i++) if (!existing.has(`${base}${i}`)) return `${base}${i}`;
  throw conflict('Could not generate a unique project key — please choose one');
}

async function loadProject(req: Request) {
  const project = await prisma.project.findFirst({
    where: { id: param(req, 'projectId'), workspaceId: param(req, 'workspaceId') },
    include: PROJECT_INCLUDE,
  });
  if (!project) throw notFound('Project not found in this workspace');
  return project;
}

function assertOwnerOrAdmin(req: Request, ownerId: string, action: string) {
  if (req.workspaceMember!.role !== Role.ADMIN && ownerId !== req.user!.id) {
    throw forbidden(`Only the project owner or a workspace admin can ${action}`);
  }
}

// ─── CRUD ────────────────────────────────────────────────────────────────────

router.post('/', requireWorkspaceRole(EDITOR_ROLES), async (req, res) => {
  const input = parse(createProjectSchema, req.body);
  const workspaceId = param(req, 'workspaceId');
  const userId = req.user!.id;
  const key = await uniqueProjectKey(workspaceId, input.name, input.key);

  const project = await prisma.$transaction(async (tx) => {
    const created = await tx.project.create({
      data: { name: input.name, description: input.description ?? null, key, workspaceId, ownerId: userId },
      include: PROJECT_INCLUDE,
    });
    await logActivity(tx, {
      action: 'project.created',
      entityType: 'Project',
      entityId: created.id,
      workspaceId,
      projectId: created.id,
      userId,
      metadata: { name: created.name, key },
    });
    return created;
  });

  emitToWorkspace(workspaceId, 'project:created', { workspaceId, project, actorId: userId });
  res.status(201).json({ project });
});

router.get('/', requireWorkspaceRole(ALL_ROLES), async (req, res) => {
  const projects = await prisma.project.findMany({
    where: { workspaceId: param(req, 'workspaceId') },
    include: PROJECT_INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  res.json({ projects });
});

router.get('/:projectId', requireWorkspaceRole(ALL_ROLES), async (req, res) => {
  res.json({ project: await loadProject(req) });
});

router.patch('/:projectId', requireWorkspaceRole(EDITOR_ROLES), async (req, res) => {
  const input = parse(updateProjectSchema, req.body);
  const existing = await loadProject(req);
  const workspaceId = param(req, 'workspaceId');

  const project = await prisma.$transaction(async (tx) => {
    const updated = await tx.project.update({ where: { id: existing.id }, data: input, include: PROJECT_INCLUDE });
    await logActivity(tx, {
      action: 'project.updated',
      entityType: 'Project',
      entityId: existing.id,
      workspaceId,
      projectId: existing.id,
      userId: req.user!.id,
      metadata: input as Prisma.InputJsonValue,
    });
    return updated;
  });

  emitToWorkspace(workspaceId, 'project:updated', { workspaceId, project, actorId: req.user!.id });
  res.json({ project });
});

router.delete('/:projectId', requireWorkspaceRole(EDITOR_ROLES), async (req, res) => {
  const existing = await loadProject(req);
  assertOwnerOrAdmin(req, existing.ownerId, 'delete it');
  const workspaceId = param(req, 'workspaceId');

  await prisma.$transaction(async (tx) => {
    await tx.project.delete({ where: { id: existing.id } });
    await logActivity(tx, {
      action: 'project.deleted',
      entityType: 'Project',
      entityId: existing.id,
      workspaceId,
      projectId: existing.id,
      userId: req.user!.id,
      metadata: { name: existing.name, key: existing.key },
    });
  });

  emitToWorkspace(workspaceId, 'project:deleted', { workspaceId, projectId: existing.id, actorId: req.user!.id });
  res.json({ message: 'Project deleted successfully' });
});

// ─── Public roadmap settings ─────────────────────────────────────────────────

router.patch('/:projectId/roadmap', requireWorkspaceRole(EDITOR_ROLES), async (req, res) => {
  const input = parse(roadmapSettingsSchema, req.body);
  const existing = await loadProject(req);
  assertOwnerOrAdmin(req, existing.ownerId, 'change roadmap settings');

  let publicSlug = input.publicSlug ?? existing.publicSlug;
  if (input.publicSlug) {
    const taken = await prisma.project.findFirst({
      where: { publicSlug: input.publicSlug, id: { not: existing.id } },
      select: { id: true },
    });
    if (taken) throw conflict('That public URL is already taken');
  }
  if (!publicSlug && input.isPublic) {
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: existing.workspaceId }, select: { slug: true } });
    const base = `${ws.slug}-${existing.key.toLowerCase()}`;
    publicSlug = base;
    for (let i = 2; await prisma.project.findFirst({ where: { publicSlug }, select: { id: true } }); i++) {
      publicSlug = `${base}-${i}`;
    }
  }

  const project = await prisma.project.update({
    where: { id: existing.id },
    data: {
      ...(input.isPublic !== undefined ? { isPublic: input.isPublic } : {}),
      ...(input.acceptFeedback !== undefined ? { acceptFeedback: input.acceptFeedback } : {}),
      publicSlug,
    },
    include: PROJECT_INCLUDE,
  });
  emitToWorkspace(existing.workspaceId, 'project:updated', { workspaceId: existing.workspaceId, project, actorId: req.user!.id });
  res.json({ project });
});

// ─── Feedback triage (submissions from the public roadmap) ───────────────────

const feedbackQuery = z.object({ status: z.nativeEnum(FeedbackStatus).optional() });

router.get('/:projectId/feedback', requireWorkspaceRole(ALL_ROLES), async (req, res) => {
  const { status } = parse(feedbackQuery, req.query);
  const project = await loadProject(req);
  const feedback = await prisma.feedbackItem.findMany({
    where: { projectId: project.id, ...(status ? { status } : {}) },
    select: { id: true, title: true, body: true, authorName: true, status: true, taskId: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  res.json({ feedback });
});

router.post('/:projectId/feedback/:feedbackId/accept', requireWorkspaceRole(EDITOR_ROLES), async (req, res) => {
  const project = await loadProject(req);
  const feedbackId = param(req, 'feedbackId');

  // Claim atomically so two teammates clicking "Accept" can't create two tasks.
  const { count } = await prisma.feedbackItem.updateMany({
    where: { id: feedbackId, projectId: project.id, status: FeedbackStatus.NEW },
    data: { status: FeedbackStatus.ACCEPTED },
  });
  if (count === 0) throw conflict('This feedback was already triaged');

  const item = await prisma.feedbackItem.findUniqueOrThrow({ where: { id: feedbackId } });
  const credit = item.authorName ? `Submitted via the public roadmap by ${item.authorName}.` : 'Submitted via the public roadmap.';
  const task = await createTask({
    workspaceId: project.workspaceId,
    projectId: project.id,
    userId: req.user!.id,
    input: {
      title: item.title,
      description: [item.body, credit].filter(Boolean).join('\n\n'),
      isPublic: true,
    },
  });
  const feedback = await prisma.feedbackItem.update({ where: { id: feedbackId }, data: { taskId: task.id } });
  res.status(201).json({ feedback, task });
});

router.post('/:projectId/feedback/:feedbackId/decline', requireWorkspaceRole(EDITOR_ROLES), async (req, res) => {
  const project = await loadProject(req);
  const { count } = await prisma.feedbackItem.updateMany({
    where: { id: param(req, 'feedbackId'), projectId: project.id, status: FeedbackStatus.NEW },
    data: { status: FeedbackStatus.DECLINED },
  });
  if (count === 0) throw conflict('This feedback was already triaged');
  res.json({ message: 'Feedback declined' });
});

export default router;
