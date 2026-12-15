import { Prisma } from '@prisma/client';

export const USER_PUBLIC_SELECT = {
  id: true,
  name: true,
  email: true,
  avatarUrl: true,
} as const;

export const TASK_INCLUDE = {
  assignee: { select: USER_PUBLIC_SELECT },
  creator: { select: USER_PUBLIC_SELECT },
  project: { select: { key: true } },
  labels: { select: { label: { select: { id: true, name: true, color: true } } } },
  githubLinks: {
    select: { id: true, number: true, title: true, url: true, state: true, repoFullName: true },
    orderBy: { updatedAt: 'desc' },
  },
  _count: { select: { comments: true, votes: true } },
} satisfies Prisma.TaskInclude;

export type TaskWithRelations = Prisma.TaskGetPayload<{ include: typeof TASK_INCLUDE }>;

/** API shape of a task: flattens labels/counts and adds the human key (WEB-42). */
export function serializeTask(task: TaskWithRelations) {
  const { project, labels, _count, ...rest } = task;
  return {
    ...rest,
    key: `${project.key}-${task.number}`,
    labels: labels.map((l) => l.label),
    commentCount: _count.comments,
    voteCount: _count.votes,
  };
}

export type SerializedTask = ReturnType<typeof serializeTask>;

export function publicUser(user: {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  githubLogin?: string | null;
  isDemo?: boolean;
  password?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    githubLogin: user.githubLogin ?? null,
    isDemo: user.isDemo ?? false,
    hasPassword: Boolean(user.password),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
