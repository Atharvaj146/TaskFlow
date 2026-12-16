import { NotificationType, Prisma, Task, TaskStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError, badRequest, conflict, notFound } from '../lib/errors';
import { serializeTask, SerializedTask, TASK_INCLUDE } from '../lib/serialize';
import {
  BoardQueryInput,
  CreateTaskInput,
  MoveTaskInput,
  TaskQueryInput,
  UpdateTaskInput,
} from '../schemas/task.schema';
import { emitToWorkspace } from '../socket/io';
import { logActivity } from './activity.service';
import { notify } from './notification.service';

/** Kept for backwards compatibility with existing imports. */
export class ServiceError extends AppError {}
export { USER_PUBLIC_SELECT, TASK_INCLUDE } from '../lib/serialize';

type Tx = Prisma.TransactionClient;

// ─── Ordering (sparse float positions) ───────────────────────────────────────
// Each column is ordered by `position`. Inserting between two cards takes the
// midpoint, so a drag rewrites exactly one row. When two neighbours get too
// close (~50 bisections in the same spot) the column is renumbered once.

const GAP = 1024;
const MIN_GAP = 1e-6;

/** Transactions that renumbered a column; their callers tell clients to refetch the board. */
const rebalancedIn = new WeakSet<Tx>();

async function rebalanceColumn(tx: Tx, projectId: string, status: TaskStatus) {
  rebalancedIn.add(tx);
  const rows = await tx.task.findMany({
    where: { projectId, status },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });
  for (let i = 0; i < rows.length; i++) {
    await tx.task.update({ where: { id: rows[i]!.id }, data: { position: (i + 1) * GAP } });
  }
}

export async function topOfColumn(tx: Tx, projectId: string, status: TaskStatus, excludeId?: string): Promise<number> {
  const first = await tx.task.findFirst({
    where: { projectId, status, ...(excludeId ? { id: { not: excludeId } } : {}) },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { position: true },
  });
  return first ? first.position - GAP : GAP;
}

/**
 * Resolve the drop position from one anchor neighbour. Only the anchor comes
 * from the client; the other neighbour is read from the database, so a stale
 * client view can never produce an out-of-range position.
 */
async function positionForDrop(
  tx: Tx,
  projectId: string,
  status: TaskStatus,
  movingId: string,
  afterId?: string | null,
  beforeId?: string | null,
  retried = false
): Promise<number> {
  const notMoving = { id: { not: movingId } };

  if (afterId && afterId !== movingId) {
    const above = await tx.task.findFirst({ where: { id: afterId, projectId, status }, select: { position: true } });
    if (above) {
      const below = await tx.task.findFirst({
        where: { projectId, status, position: { gt: above.position }, ...notMoving },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: { position: true },
      });
      if (!below) return above.position + GAP;
      if (below.position - above.position < MIN_GAP && !retried) {
        await rebalanceColumn(tx, projectId, status);
        return positionForDrop(tx, projectId, status, movingId, afterId, beforeId, true);
      }
      return (above.position + below.position) / 2;
    }
  }

  if (beforeId && beforeId !== movingId) {
    const below = await tx.task.findFirst({ where: { id: beforeId, projectId, status }, select: { position: true } });
    if (below) {
      const above = await tx.task.findFirst({
        where: { projectId, status, position: { lt: below.position }, ...notMoving },
        orderBy: [{ position: 'desc' }, { id: 'desc' }],
        select: { position: true },
      });
      if (!above) return below.position - GAP;
      if (below.position - above.position < MIN_GAP && !retried) {
        await rebalanceColumn(tx, projectId, status);
        return positionForDrop(tx, projectId, status, movingId, afterId, beforeId, true);
      }
      return (above.position + below.position) / 2;
    }
  }

  return topOfColumn(tx, projectId, status, movingId);
}

// ─── Validation helpers ──────────────────────────────────────────────────────

async function assertAssignee(workspaceId: string, assigneeId: string | null | undefined) {
  if (!assigneeId) return;
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: assigneeId } },
    select: { id: true },
  });
  if (!member) throw badRequest('Assignee must be a member of this workspace');
}

async function assertLabels(workspaceId: string, labelIds: string[] | undefined) {
  if (!labelIds || labelIds.length === 0) return;
  const unique = [...new Set(labelIds)];
  const count = await prisma.label.count({ where: { workspaceId, id: { in: unique } } });
  if (count !== unique.length) throw badRequest('One or more labels do not belong to this workspace');
}

// ─── Change tracking for the audit log ───────────────────────────────────────

const TRACKED_FIELDS = ['title', 'description', 'priority', 'assigneeId', 'dueDate', 'isPublic'] as const;
type TrackedField = (typeof TRACKED_FIELDS)[number];
type Change = { from: Prisma.JsonValue; to: Prisma.JsonValue };

function toJson(value: unknown): Prisma.JsonValue {
  if (value instanceof Date) return value.toISOString();
  if (value === undefined || value === null) return null;
  return value as Prisma.JsonValue;
}

function diffFields(existing: Task, input: Partial<Record<TrackedField, unknown>>): Record<string, Change> {
  const changes: Record<string, Change> = {};
  for (const field of TRACKED_FIELDS) {
    if (!(field in input) || input[field] === undefined) continue;
    const from = toJson(existing[field]);
    const to = toJson(input[field]);
    if (from !== to) changes[field] = { from, to };
  }
  return changes;
}

function taskKeyOf(task: SerializedTask) {
  return { taskKey: task.key, taskTitle: task.title, projectId: task.projectId };
}

// ─── Commands ────────────────────────────────────────────────────────────────

export async function createTask(params: {
  workspaceId: string;
  projectId: string;
  userId: string;
  input: CreateTaskInput;
}): Promise<SerializedTask> {
  const { workspaceId, projectId, userId, input } = params;
  const status = input.status ?? TaskStatus.TODO;
  const labelIds = input.labelIds ? [...new Set(input.labelIds)] : [];

  await assertAssignee(workspaceId, input.assigneeId);
  await assertLabels(workspaceId, labelIds);

  const task = await prisma.$transaction(async (tx) => {
    // Row-locking increment → gap-free, collision-free task numbers per project.
    const project = await tx.project.update({
      where: { id: projectId },
      data: { taskCounter: { increment: 1 } },
      select: { taskCounter: true, key: true },
    });

    const created = await tx.task.create({
      data: {
        number: project.taskCounter,
        title: input.title,
        description: input.description ?? null,
        status,
        priority: input.priority,
        position: await topOfColumn(tx, projectId, status),
        workspaceId,
        projectId,
        assigneeId: input.assigneeId ?? null,
        creatorId: userId,
        dueDate: input.dueDate ?? null,
        isPublic: input.isPublic ?? false,
        completedAt: status === TaskStatus.DONE ? new Date() : null,
        labels: labelIds.length ? { create: labelIds.map((labelId) => ({ labelId })) } : undefined,
      },
      include: TASK_INCLUDE,
    });

    await logActivity(tx, {
      action: 'task.created',
      entityType: 'Task',
      entityId: created.id,
      workspaceId,
      projectId,
      userId,
      taskId: created.id,
      metadata: {
        title: created.title,
        status: created.status,
        priority: created.priority,
        assigneeId: created.assigneeId,
        number: created.number,
      },
    });

    return serializeTask(created);
  });

  emitToWorkspace(workspaceId, 'task:created', { task, projectId, workspaceId, actorId: userId });

  if (task.assigneeId) {
    await notify([
      { userId: task.assigneeId, workspaceId, type: NotificationType.ASSIGNED, actorId: userId, taskId: task.id, data: taskKeyOf(task) },
    ]);
  }

  return task;
}

async function loadSerialized(tx: Tx | typeof prisma, taskId: string): Promise<SerializedTask> {
  const task = await tx.task.findUnique({ where: { id: taskId }, include: TASK_INCLUDE });
  if (!task) throw notFound('Task not found');
  return serializeTask(task);
}

async function staleVersion(tx: Tx, taskId: string): Promise<never> {
  const current = await loadSerialized(tx, taskId);
  throw conflict('This task was changed by someone else. Review the latest version and try again.', { task: current });
}

export async function updateTask(params: {
  workspaceId: string;
  projectId: string;
  taskId: string;
  userId: string;
  input: UpdateTaskInput;
}): Promise<SerializedTask> {
  const { workspaceId, projectId, taskId, userId, input } = params;
  const { version, labelIds, status, ...fields } = input;

  await assertAssignee(workspaceId, fields.assigneeId);
  await assertLabels(workspaceId, labelIds);

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.task.findFirst({
      where: { id: taskId, projectId, workspaceId },
      include: { labels: { select: { labelId: true, label: { select: { name: true } } } } },
    });
    if (!existing) return null;
    if (version !== undefined && version !== existing.version) await staleVersion(tx, taskId);

    const changes = diffFields(existing, fields);
    const statusChanged = status !== undefined && status !== existing.status;

    let labelChange: Change | null = null;
    let nextLabelIds: string[] | null = null;
    if (labelIds) {
      const before = existing.labels.map((l) => l.labelId).sort();
      const after = [...new Set(labelIds)].sort();
      if (before.join(',') !== after.join(',')) {
        nextLabelIds = after;
        const names = await tx.label.findMany({ where: { id: { in: after } }, select: { name: true } });
        labelChange = {
          from: existing.labels.map((l) => l.label.name).sort(),
          to: names.map((l) => l.name).sort(),
        };
        changes['labels'] = labelChange;
      }
    }

    // Nothing actually changed → no write, no log entry, no broadcast.
    if (!statusChanged && Object.keys(changes).length === 0) {
      return { task: await loadSerialized(tx, taskId), statusChanged: false, changed: false, fromStatus: existing.status };
    }

    const data: Prisma.TaskUncheckedUpdateManyInput = { version: { increment: 1 } };
    for (const key of Object.keys(changes)) {
      if (key !== 'labels') (data as Record<string, unknown>)[key] = fields[key as keyof typeof fields];
    }
    if (statusChanged) {
      data.status = status;
      data.position = await topOfColumn(tx, projectId, status!, taskId);
      data.completedAt = status === TaskStatus.DONE ? new Date() : null;
    }

    // Compare-and-swap on version guards against a concurrent write between read and update.
    const { count } = await tx.task.updateMany({ where: { id: taskId, version: existing.version }, data });
    if (count === 0) await staleVersion(tx, taskId);

    if (nextLabelIds) {
      await tx.taskLabel.deleteMany({ where: { taskId } });
      if (nextLabelIds.length) {
        await tx.taskLabel.createMany({ data: nextLabelIds.map((labelId) => ({ taskId, labelId })) });
      }
    }

    if (statusChanged) {
      await logActivity(tx, {
        action: 'task.status_changed',
        entityType: 'Task',
        entityId: taskId,
        workspaceId,
        projectId,
        userId,
        taskId,
        metadata: { from: existing.status, to: status! },
      });
    }

    if (Object.keys(changes).length > 0) {
      await logActivity(tx, {
        action: 'task.updated',
        entityType: 'Task',
        entityId: taskId,
        workspaceId,
        projectId,
        userId,
        taskId,
        metadata: { changes: changes as Prisma.InputJsonValue },
      });
    }

    return { task: await loadSerialized(tx, taskId), statusChanged, changed: true, fromStatus: existing.status, changes };
  });

  if (!result) throw notFound('Task not found');
  const { task } = result;

  if (result.statusChanged) {
    emitToWorkspace(workspaceId, 'task:moved', {
      task,
      fromStatus: result.fromStatus,
      toStatus: task.status,
      projectId,
      workspaceId,
      actorId: userId,
    });
  }
  if (result.changed && result.changes && Object.keys(result.changes).length > 0) {
    emitToWorkspace(workspaceId, 'task:updated', { task, projectId, workspaceId, actorId: userId });
  }
  if (result.changes?.['assigneeId'] && task.assigneeId) {
    await notify([
      { userId: task.assigneeId, workspaceId, type: NotificationType.ASSIGNED, actorId: userId, taskId, data: taskKeyOf(task) },
    ]);
  }

  return task;
}

/** Drag & drop: change column and/or order in one atomic write. */
export async function moveTask(params: {
  workspaceId: string;
  projectId: string;
  taskId: string;
  userId: string;
  input: MoveTaskInput;
}): Promise<SerializedTask> {
  const { workspaceId, projectId, taskId, userId, input } = params;

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.task.findFirst({ where: { id: taskId, projectId, workspaceId } });
    if (!existing) return null;
    if (input.version !== undefined && input.version !== existing.version) await staleVersion(tx, taskId);

    const statusChanged = input.status !== existing.status;
    const position = await positionForDrop(tx, projectId, input.status, taskId, input.afterId, input.beforeId);

    const { count } = await tx.task.updateMany({
      where: { id: taskId, version: existing.version },
      data: {
        status: input.status,
        position,
        version: { increment: 1 },
        ...(statusChanged ? { completedAt: input.status === TaskStatus.DONE ? new Date() : null } : {}),
      },
    });
    if (count === 0) await staleVersion(tx, taskId);

    if (statusChanged) {
      await logActivity(tx, {
        action: 'task.status_changed',
        entityType: 'Task',
        entityId: taskId,
        workspaceId,
        projectId,
        userId,
        taskId,
        metadata: { from: existing.status, to: input.status },
      });
    }

    return { task: await loadSerialized(tx, taskId), fromStatus: existing.status, rebalanced: rebalancedIn.has(tx) };
  });

  if (!result) throw notFound('Task not found');
  // Every card in the column got a new position: cached boards are now out of order.
  if (result.rebalanced) emitToWorkspace(workspaceId, 'board:changed', { workspaceId, projectId });

  emitToWorkspace(workspaceId, 'task:moved', {
    task: result.task,
    fromStatus: result.fromStatus,
    toStatus: result.task.status,
    projectId,
    workspaceId,
    actorId: userId,
  });

  return result.task;
}

/**
 * Unassign every task of `assigneeId` (in one workspace, or everywhere), bumping
 * versions and logging the change so history replay and open boards stay true.
 * Returns the affected (workspaceId, projectId) pairs so callers can broadcast.
 */
export async function unassignTasks(
  tx: Tx,
  params: { assigneeId: string; actorId: string; workspaceId?: string }
): Promise<Array<{ workspaceId: string; projectId: string }>> {
  const tasks = await tx.task.findMany({
    where: { assigneeId: params.assigneeId, ...(params.workspaceId ? { workspaceId: params.workspaceId } : {}) },
    select: { id: true, workspaceId: true, projectId: true },
  });
  if (tasks.length === 0) return [];
  await tx.task.updateMany({
    where: { id: { in: tasks.map((t) => t.id) } },
    data: { assigneeId: null, version: { increment: 1 } },
  });
  await tx.activityLog.createMany({
    data: tasks.map((t) => ({
      action: 'task.updated',
      entityType: 'Task',
      entityId: t.id,
      workspaceId: t.workspaceId,
      projectId: t.projectId,
      userId: params.actorId,
      taskId: t.id,
      metadata: { changes: { assigneeId: { from: params.assigneeId, to: null } } },
    })),
  });
  const seen = new Map<string, { workspaceId: string; projectId: string }>();
  for (const t of tasks) seen.set(t.projectId, { workspaceId: t.workspaceId, projectId: t.projectId });
  return [...seen.values()];
}

export async function deleteTask(params: {
  workspaceId: string;
  projectId: string;
  taskId: string;
  userId: string;
}) {
  const { workspaceId, projectId, taskId, userId } = params;

  const deleted = await prisma.$transaction(async (tx) => {
    const existing = await tx.task.findFirst({
      where: { id: taskId, projectId, workspaceId },
      include: { project: { select: { key: true } } },
    });
    if (!existing) return null;

    await tx.task.delete({ where: { id: existing.id } });
    await logActivity(tx, {
      action: 'task.deleted',
      entityType: 'Task',
      entityId: existing.id,
      workspaceId,
      projectId,
      userId,
      taskId: null,
      metadata: {
        title: existing.title,
        number: existing.number,
        key: `${existing.project.key}-${existing.number}`,
        projectId: existing.projectId,
        status: existing.status,
      },
    });
    return existing;
  });

  if (!deleted) throw notFound('Task not found');

  emitToWorkspace(workspaceId, 'task:deleted', { taskId: deleted.id, projectId, workspaceId, actorId: userId });
  return deleted;
}

// ─── Queries ─────────────────────────────────────────────────────────────────

function filterWhere(
  workspaceId: string,
  projectId: string,
  q: { priority?: TaskQueryInput['priority']; assigneeId?: string; labelId?: string; search?: string }
): Prisma.TaskWhereInput {
  return {
    workspaceId,
    projectId,
    ...(q.priority ? { priority: q.priority } : {}),
    ...(q.assigneeId ? { assigneeId: q.assigneeId === 'unassigned' ? null : q.assigneeId } : {}),
    ...(q.labelId ? { labels: { some: { labelId: q.labelId } } } : {}),
    ...(q.search
      ? {
          // Served by the pg_trgm GIN indexes on title/description.
          OR: [
            { title: { contains: q.search, mode: 'insensitive' } },
            { description: { contains: q.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}

/** Flat, cursor-paginated list (newest first). Used by the list view and the API. */
export async function listTasks(params: { workspaceId: string; projectId: string; query: TaskQueryInput }) {
  const { workspaceId, projectId, query } = params;
  const where: Prisma.TaskWhereInput = {
    ...filterWhere(workspaceId, projectId, { ...query, search: query.search ?? query.q }),
    ...(query.status ? { status: query.status } : {}),
  };

  const rows = await prisma.task.findMany({
    where,
    include: TASK_INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });

  const hasMore = rows.length > query.limit;
  const tasks = (hasMore ? rows.slice(0, query.limit) : rows).map(serializeTask);
  return {
    tasks,
    pagination: { nextCursor: hasMore ? (tasks[tasks.length - 1]?.id ?? null) : null, hasMore, limit: query.limit },
  };
}

/**
 * The whole board in one request: every open task in column order, the most
 * recently completed tasks, and exact per-column totals (so counts are never
 * wrong just because a column is truncated).
 */
export async function getBoard(params: { workspaceId: string; projectId: string; query: BoardQueryInput }) {
  const { workspaceId, projectId, query } = params;
  const base = filterWhere(workspaceId, projectId, query);

  const [open, done, grouped] = await Promise.all([
    prisma.task.findMany({
      where: { ...base, status: { not: TaskStatus.DONE } },
      include: TASK_INCLUDE,
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      take: 2000,
    }),
    prisma.task.findMany({
      where: { ...base, status: TaskStatus.DONE },
      include: TASK_INCLUDE,
      orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
      take: query.doneLimit,
    }),
    prisma.task.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
  ]);

  const counts: Record<TaskStatus, number> = { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };
  for (const g of grouped) counts[g.status] = g._count._all;

  return { tasks: [...open, ...done].map(serializeTask), counts };
}

export async function getTaskById(params: { workspaceId: string; projectId: string; taskId: string }) {
  const task = await prisma.task.findFirst({
    where: { id: params.taskId, projectId: params.projectId, workspaceId: params.workspaceId },
    include: TASK_INCLUDE,
  });
  if (!task) throw notFound('Task not found');
  return serializeTask(task);
}
