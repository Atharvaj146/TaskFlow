import { Prisma, Task } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { CreateTaskInput, TaskQueryInput, UpdateTaskInput } from '../schemas/task.schema';
import { emitToWorkspace } from '../socket/io';

export const USER_PUBLIC_SELECT = {
  id: true,
  name: true,
  email: true,
  avatarUrl: true,
} as const;

export const TASK_INCLUDE = {
  assignee: { select: USER_PUBLIC_SELECT },
  creator: { select: USER_PUBLIC_SELECT },
} as const;

export class ServiceError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ServiceError';
    this.status = status;
  }
}

async function isWorkspaceMember(workspaceId: string, userId: string): Promise<boolean> {
  const member = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId,
      },
    },
    select: { id: true },
  });
  return Boolean(member);
}

function serializeField(value: unknown): Prisma.JsonValue {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value === undefined || value === null) {
    return null;
  }
  return value as Prisma.JsonValue;
}

function computeTaskChanges(
  existing: Task,
  updated: Task
): Record<string, { from: Prisma.JsonValue; to: Prisma.JsonValue }> {
  const trackedFields: Array<
    keyof Pick<Task, 'title' | 'description' | 'priority' | 'assigneeId' | 'dueDate'>
  > = ['title', 'description', 'priority', 'assigneeId', 'dueDate'];

  const changes: Record<string, { from: Prisma.JsonValue; to: Prisma.JsonValue }> = {};

  for (const field of trackedFields) {
    const prev = serializeField(existing[field]);
    const next = serializeField(updated[field]);
    if (prev !== next) {
      changes[field] = { from: prev, to: next };
    }
  }

  return changes;
}

export async function createTask(params: {
  workspaceId: string;
  projectId: string;
  userId: string;
  input: CreateTaskInput;
}) {
  const { workspaceId, projectId, userId, input } = params;
  const { title, description, status, priority, assigneeId, dueDate } = input;

  if (assigneeId) {
    const validAssignee = await isWorkspaceMember(workspaceId, assigneeId);
    if (!validAssignee) {
      throw new ServiceError(400, 'Assignee must be a member of this workspace');
    }
  }

  const task = await prisma.$transaction(async (tx) => {
    const created = await tx.task.create({
      data: {
        title,
        description: description ?? null,
        status,
        priority,
        workspaceId,
        projectId,
        assigneeId: assigneeId ?? null,
        creatorId: userId,
        dueDate: dueDate ?? null,
      },
      include: TASK_INCLUDE,
    });

    await tx.activityLog.create({
      data: {
        action: 'task.created',
        entityType: 'Task',
        entityId: created.id,
        workspaceId,
        userId,
        taskId: created.id,
        metadata: {
          title: created.title,
          status: created.status,
          priority: created.priority,
          assigneeId: created.assigneeId,
        },
      },
    });

    return created;
  });

  emitToWorkspace(workspaceId, 'task:created', {
    task,
    projectId,
    workspaceId,
    actorId: userId,
  });

  return task;
}

export async function listTasks(params: {
  workspaceId: string;
  projectId: string;
  query: TaskQueryInput;
}) {
  const { workspaceId, projectId, query } = params;
  const { status, priority, assigneeId, search, q, cursor, limit } = query;
  const searchTerm = search ?? q;

  const where: Prisma.TaskWhereInput = {
    workspaceId,
    projectId,
    ...(status ? { status } : {}),
    ...(priority ? { priority } : {}),
    ...(assigneeId
      ? { assigneeId: assigneeId === 'unassigned' ? null : assigneeId }
      : {}),
    ...(searchTerm
      ? {
          OR: [
            { title: { contains: searchTerm, mode: 'insensitive' } },
            { description: { contains: searchTerm, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const rows = await prisma.task.findMany({
    where,
    include: TASK_INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });

  const hasMore = rows.length > limit;
  const tasks = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? tasks[tasks.length - 1]?.id ?? null : null;

  return {
    tasks,
    pagination: {
      nextCursor,
      hasMore,
      limit,
    },
  };
}

export async function getTaskById(params: {
  workspaceId: string;
  projectId: string;
  taskId: string;
}) {
  const { workspaceId, projectId, taskId } = params;

  const task = await prisma.task.findFirst({
    where: {
      id: taskId,
      projectId,
      workspaceId,
    },
    include: TASK_INCLUDE,
  });

  if (!task) {
    throw new ServiceError(404, 'Task not found');
  }

  return task;
}

export async function updateTask(params: {
  workspaceId: string;
  projectId: string;
  taskId: string;
  userId: string;
  input: UpdateTaskInput;
}) {
  const { workspaceId, projectId, taskId, userId, input } = params;

  if (input.assigneeId) {
    const validAssignee = await isWorkspaceMember(workspaceId, input.assigneeId);
    if (!validAssignee) {
      throw new ServiceError(400, 'Assignee must be a member of this workspace');
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.task.findFirst({
      where: {
        id: taskId,
        projectId,
        workspaceId,
      },
    });

    if (!existing) {
      return null;
    }

    const updated = await tx.task.update({
      where: { id: existing.id },
      data: input,
      include: TASK_INCLUDE,
    });

    const statusChanged = existing.status !== updated.status;
    const changes = computeTaskChanges(existing, updated);

    if (statusChanged) {
      await tx.activityLog.create({
        data: {
          action: 'task.status_changed',
          entityType: 'Task',
          entityId: updated.id,
          workspaceId,
          userId,
          taskId: updated.id,
          metadata: {
            from: existing.status,
            to: updated.status,
          },
        },
      });
    }

    if (Object.keys(changes).length > 0 || !statusChanged) {
      await tx.activityLog.create({
        data: {
          action: 'task.updated',
          entityType: 'Task',
          entityId: updated.id,
          workspaceId,
          userId,
          taskId: updated.id,
          metadata: {
            changes: changes as Prisma.InputJsonValue,
          },
        },
      });
    }

    return {
      updated,
      statusChanged,
      fromStatus: existing.status,
      hasFieldChanges: Object.keys(changes).length > 0,
    };
  });

  if (!result) {
    throw new ServiceError(404, 'Task not found');
  }

  if (result.statusChanged) {
    emitToWorkspace(workspaceId, 'task:moved', {
      task: result.updated,
      fromStatus: result.fromStatus,
      toStatus: result.updated.status,
      projectId,
      workspaceId,
      actorId: userId,
    });
  }

  if (result.hasFieldChanges || !result.statusChanged) {
    emitToWorkspace(workspaceId, 'task:updated', {
      task: result.updated,
      projectId,
      workspaceId,
      actorId: userId,
    });
  }

  return result.updated;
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
      where: {
        id: taskId,
        projectId,
        workspaceId,
      },
    });

    if (!existing) {
      return null;
    }

    await tx.task.delete({
      where: { id: existing.id },
    });

    await tx.activityLog.create({
      data: {
        action: 'task.deleted',
        entityType: 'Task',
        entityId: existing.id,
        workspaceId,
        userId,
        taskId: null,
        metadata: {
          title: existing.title,
          projectId: existing.projectId,
          status: existing.status,
        },
      },
    });

    return existing;
  });

  if (!deleted) {
    throw new ServiceError(404, 'Task not found');
  }

  emitToWorkspace(workspaceId, 'task:deleted', {
    taskId: deleted.id,
    projectId,
    workspaceId,
    actorId: userId,
  });

  return deleted;
}
