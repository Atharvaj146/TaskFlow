import { Prisma, PrismaClient } from '@prisma/client';

type Db = Prisma.TransactionClient | PrismaClient;

export interface ActivityEntry {
  action: string;
  entityType: 'Task' | 'Project' | 'WorkspaceMember' | 'Workspace' | 'Comment' | 'Label' | 'Invite' | 'Feedback';
  entityId: string;
  workspaceId: string;
  projectId?: string | null;
  /** null = system actor (e.g. GitHub webhook) */
  userId: string | null;
  taskId?: string | null;
  metadata?: Prisma.InputJsonValue;
}

/**
 * Append an event to the activity log. Always call it with the same transaction
 * client as the write it describes, so the log can never disagree with the data.
 */
export function logActivity(db: Db, entry: ActivityEntry) {
  return db.activityLog.create({
    data: {
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      workspaceId: entry.workspaceId,
      projectId: entry.projectId ?? null,
      userId: entry.userId,
      taskId: entry.taskId ?? null,
      metadata: entry.metadata,
    },
  });
}

export const ACTIVITY_INCLUDE = {
  user: { select: { id: true, name: true, email: true, avatarUrl: true } },
} as const;
