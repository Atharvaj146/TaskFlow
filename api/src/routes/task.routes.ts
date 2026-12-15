import { Router, Request, Response, NextFunction } from 'express';
import { NotificationType, Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { forbidden, notFound } from '../lib/errors';
import { USER_PUBLIC_SELECT } from '../lib/serialize';
import { ALL_ROLES, EDITOR_ROLES, requireWorkspaceRole } from '../middleware/workspace.middleware';
import { parse } from '../middleware/validate';
import {
  boardQuerySchema,
  commentSchema,
  createTaskSchema,
  moveTaskSchema,
  taskQuerySchema,
  updateTaskSchema,
} from '../schemas/task.schema';
import { createTask, deleteTask, getBoard, getTaskById, listTasks, moveTask, updateTask } from '../services/task.service';
import { logActivity } from '../services/activity.service';
import { notify } from '../services/notification.service';
import { emitToWorkspace } from '../socket/io';
import { param } from '../lib/params';

const router: Router = Router({ mergeParams: true });

/** Ensures `:projectId` exists inside the already-authorized `:workspaceId`. */
async function requireProjectInWorkspace(req: Request, _res: Response, next: NextFunction) {
  const project = await prisma.project.findFirst({
    where: { id: param(req, 'projectId'), workspaceId: param(req, 'workspaceId') },
    select: { id: true },
  });
  if (!project) return next(notFound('Project not found in this workspace'));
  return next();
}

const scope = (req: Request) => ({
  workspaceId: param(req, 'workspaceId'),
  projectId: param(req, 'projectId'),
});
const ids = (req: Request) => ({ ...scope(req), taskId: param(req, 'taskId') });

const read = [requireWorkspaceRole(ALL_ROLES), requireProjectInWorkspace];
const write = [requireWorkspaceRole(EDITOR_ROLES), requireProjectInWorkspace];

// ─── Tasks ───────────────────────────────────────────────────────────────────

router.post('/', ...write, async (req, res) => {
  const input = parse(createTaskSchema, req.body);
  const { workspaceId, projectId } = scope(req);
  const task = await createTask({ workspaceId, projectId, userId: req.user!.id, input });
  res.status(201).json({ task });
});

router.get('/', ...read, async (req, res) => {
  const query = parse(taskQuerySchema, req.query);
  const { workspaceId, projectId } = scope(req);
  res.json(await listTasks({ workspaceId, projectId, query }));
});

router.get('/board', ...read, async (req, res) => {
  const query = parse(boardQuerySchema, req.query);
  const { workspaceId, projectId } = scope(req);
  res.json(await getBoard({ workspaceId, projectId, query }));
});

router.get('/:taskId', ...read, async (req, res) => {
  res.json({ task: await getTaskById(ids(req)) });
});

router.patch('/:taskId', ...write, async (req, res) => {
  const input = parse(updateTaskSchema, req.body);
  const task = await updateTask({ ...ids(req), userId: req.user!.id, input });
  res.json({ task });
});

router.post('/:taskId/move', ...write, async (req, res) => {
  const input = parse(moveTaskSchema, req.body);
  const task = await moveTask({ ...ids(req), userId: req.user!.id, input });
  res.json({ task });
});

/** Only the task's creator or a workspace ADMIN may delete it. */
router.delete('/:taskId', ...write, async (req, res) => {
  const { workspaceId, projectId, taskId } = ids(req);
  const task = await prisma.task.findFirst({
    where: { id: taskId, projectId, workspaceId },
    select: { creatorId: true },
  });
  if (!task) throw notFound('Task not found');
  if (req.workspaceMember!.role !== Role.ADMIN && task.creatorId !== req.user!.id) {
    throw forbidden('Only the task creator or a workspace admin can delete this task');
  }
  await deleteTask({ workspaceId, projectId, taskId, userId: req.user!.id });
  res.json({ message: 'Task deleted successfully' });
});

// ─── Comments ────────────────────────────────────────────────────────────────

const COMMENT_SELECT = {
  id: true,
  taskId: true,
  body: true,
  createdAt: true,
  updatedAt: true,
  author: { select: USER_PUBLIC_SELECT },
} as const;

async function loadTask(req: Request) {
  const { workspaceId, projectId, taskId } = ids(req);
  const task = await prisma.task.findFirst({
    where: { id: taskId, projectId, workspaceId },
    select: { id: true, title: true, number: true, assigneeId: true, creatorId: true, project: { select: { key: true } } },
  });
  if (!task) throw notFound('Task not found');
  return task;
}

router.get('/:taskId/comments', ...read, async (req, res) => {
  const task = await loadTask(req);
  const comments = await prisma.comment.findMany({
    where: { taskId: task.id },
    select: COMMENT_SELECT,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 500,
  });
  res.json({ comments });
});

router.post('/:taskId/comments', ...write, async (req, res) => {
  const { workspaceId, projectId } = ids(req);
  const input = parse(commentSchema, req.body);
  const task = await loadTask(req);
  const userId = req.user!.id;

  const comment = await prisma.$transaction(async (tx) => {
    const created = await tx.comment.create({
      data: { taskId: task.id, authorId: userId, body: input.body },
      select: COMMENT_SELECT,
    });
    await logActivity(tx, {
      action: 'comment.created',
      entityType: 'Comment',
      entityId: created.id,
      workspaceId,
      projectId,
      userId,
      taskId: task.id,
      metadata: { excerpt: input.body.slice(0, 140) },
    });
    return created;
  });

  emitToWorkspace(workspaceId, 'comment:created', { comment, taskId: task.id, projectId, workspaceId, actorId: userId });

  // Mentions: only people who are actually in this workspace can be notified.
  const mentionIds = [...new Set(input.mentionIds ?? [])];
  const validMentions = mentionIds.length
    ? (
        await prisma.workspaceMember.findMany({
          where: { workspaceId, userId: { in: mentionIds } },
          select: { userId: true },
        })
      ).map((m) => m.userId)
    : [];

  const data = {
    taskKey: `${task.project.key}-${task.number}`,
    taskTitle: task.title,
    projectId,
    excerpt: input.body.slice(0, 140),
  };
  const watchers = [task.assigneeId, task.creatorId].filter((id): id is string => Boolean(id));
  await notify([
    ...validMentions.map((uid) => ({ userId: uid, workspaceId, type: NotificationType.MENTION, actorId: userId, taskId: task.id, data })),
    ...watchers
      .filter((uid) => !validMentions.includes(uid))
      .map((uid) => ({ userId: uid, workspaceId, type: NotificationType.COMMENT, actorId: userId, taskId: task.id, data })),
  ]);

  res.status(201).json({ comment });
});

router.patch('/:taskId/comments/:commentId', ...write, async (req, res) => {
  const { workspaceId, projectId } = ids(req);
  const input = parse(commentSchema.pick({ body: true }), req.body);
  const task = await loadTask(req);
  const existing = await prisma.comment.findFirst({ where: { id: param(req, 'commentId'), taskId: task.id } });
  if (!existing) throw notFound('Comment not found');
  if (existing.authorId !== req.user!.id) throw forbidden('You can only edit your own comments');

  const comment = await prisma.comment.update({ where: { id: existing.id }, data: { body: input.body }, select: COMMENT_SELECT });
  emitToWorkspace(workspaceId, 'comment:updated', { comment, taskId: task.id, projectId, workspaceId, actorId: req.user!.id });
  res.json({ comment });
});

router.delete('/:taskId/comments/:commentId', ...write, async (req, res) => {
  const { workspaceId, projectId } = ids(req);
  const task = await loadTask(req);
  const existing = await prisma.comment.findFirst({ where: { id: param(req, 'commentId'), taskId: task.id } });
  if (!existing) throw notFound('Comment not found');
  if (existing.authorId !== req.user!.id && req.workspaceMember!.role !== Role.ADMIN) {
    throw forbidden('Only the author or a workspace admin can delete this comment');
  }
  await prisma.comment.delete({ where: { id: existing.id } });
  emitToWorkspace(workspaceId, 'comment:deleted', {
    commentId: existing.id,
    taskId: task.id,
    projectId,
    workspaceId,
    actorId: req.user!.id,
  });
  res.json({ message: 'Comment deleted' });
});

export default router;
