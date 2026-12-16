'use client';

import { useSyncExternalStore } from 'react';
import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type {
  Activity,
  Board,
  Comment,
  FeedbackItem,
  GithubIntegration,
  History,
  Insights,
  Invite,
  Label,
  Notification,
  Project,
  Task,
  TaskStatus,
  Workspace,
  WorkspaceListItem,
} from './types';

export const qk = {
  workspaces: ['workspaces'] as const,
  workspace: (id: string) => ['workspace', id] as const,
  projects: (wsId: string) => ['projects', wsId] as const,
  project: (wsId: string, id: string) => ['project', wsId, id] as const,
  board: (projectId: string) => ['board', projectId] as const,
  task: (taskId: string) => ['task', taskId] as const,
  comments: (taskId: string) => ['comments', taskId] as const,
  taskActivity: (taskId: string) => ['task-activity', taskId] as const,
  wsActivity: (wsId: string) => ['ws-activity', wsId] as const,
  notifications: ['notifications'] as const,
  insights: (projectId: string, days: number) => ['insights', projectId, days] as const,
  history: (projectId: string) => ['history', projectId] as const,
  github: (projectId: string) => ['github', projectId] as const,
  feedback: (projectId: string) => ['feedback', projectId] as const,
  invites: (wsId: string) => ['invites', wsId] as const,
};

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (count, err) => count < 2 && !(err instanceof Error && 'status' in err && Number(err.status) < 500),
        refetchOnWindowFocus: false,
      },
    },
  });
}

const P = (wsId: string, projectId: string) => `/workspaces/${wsId}/projects/${projectId}`;

// ─── Workspaces ──────────────────────────────────────────────────────────────

export const useWorkspaces = (enabled = true) =>
  useQuery({
    queryKey: qk.workspaces,
    queryFn: () => api<{ workspaces: WorkspaceListItem[] }>('/workspaces').then((r) => r.workspaces),
    enabled,
  });

export const useWorkspace = (wsId: string | undefined) =>
  useQuery({
    queryKey: qk.workspace(wsId ?? ''),
    queryFn: () => api<{ workspace: Workspace }>(`/workspaces/${wsId}`).then((r) => r.workspace),
    enabled: Boolean(wsId),
  });

export const useWorkspaceActivity = (wsId: string, limit = 30) =>
  useQuery({
    queryKey: qk.wsActivity(wsId),
    queryFn: () => api<{ activity: Activity[] }>(`/workspaces/${wsId}/activity?limit=${limit}`).then((r) => r.activity),
  });

export const useInvites = (wsId: string, enabled: boolean) =>
  useQuery({
    queryKey: qk.invites(wsId),
    queryFn: () => api<{ invites: Invite[] }>(`/workspaces/${wsId}/invites`).then((r) => r.invites),
    enabled,
  });

// ─── Projects ────────────────────────────────────────────────────────────────

export const useProjects = (wsId: string | undefined) =>
  useQuery({
    queryKey: qk.projects(wsId ?? ''),
    queryFn: () => api<{ projects: Project[] }>(`/workspaces/${wsId}/projects`).then((r) => r.projects),
    enabled: Boolean(wsId),
  });

export function useProject(wsId: string, projectId: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.project(wsId, projectId),
    queryFn: () => api<{ project: Project }>(P(wsId, projectId)).then((r) => r.project),
    initialData: () => qc.getQueryData<Project[]>(qk.projects(wsId))?.find((p) => p.id === projectId),
  });
}

// ─── Board & tasks ───────────────────────────────────────────────────────────

export const useBoard = (wsId: string, projectId: string) =>
  useQuery({
    queryKey: qk.board(projectId),
    queryFn: () => api<Board>(`${P(wsId, projectId)}/tasks/board?doneLimit=50`),
  });

// Tasks deleted while this tab is open. An open sheet shows "deleted" instead of refetching a 404.
const deletedTaskIds = new Set<string>();
const deletedListeners = new Set<() => void>();

export function markTaskDeleted(qc: QueryClient, taskId: string) {
  deletedTaskIds.add(taskId);
  deletedListeners.forEach((l) => l());
  const query = qc.getQueryCache().find({ queryKey: qk.task(taskId), exact: true });
  if (query && query.getObserversCount() > 0) void qc.cancelQueries({ queryKey: qk.task(taskId), exact: true });
  else qc.removeQueries({ queryKey: qk.task(taskId), exact: true });
}

export function useTaskDeleted(taskId: string | null) {
  return useSyncExternalStore(
    (cb) => {
      deletedListeners.add(cb);
      return () => void deletedListeners.delete(cb);
    },
    () => (taskId ? deletedTaskIds.has(taskId) : false),
    () => false
  );
}

export function useTask(wsId: string, projectId: string, taskId: string | null) {
  const qc = useQueryClient();
  const deleted = useTaskDeleted(taskId);
  return useQuery({
    queryKey: qk.task(taskId ?? ''),
    queryFn: () => api<{ task: Task }>(`${P(wsId, projectId)}/tasks/${taskId}`).then((r) => r.task),
    enabled: Boolean(taskId) && !deleted,
    placeholderData: () => qc.getQueryData<Board>(qk.board(projectId))?.tasks.find((t) => t.id === taskId),
  });
}

export const useComments = (wsId: string, projectId: string, taskId: string) =>
  useQuery({
    queryKey: qk.comments(taskId),
    queryFn: () => api<{ comments: Comment[] }>(`${P(wsId, projectId)}/tasks/${taskId}/comments`).then((r) => r.comments),
  });

export const useTaskActivity = (taskId: string) =>
  useQuery({
    queryKey: qk.taskActivity(taskId),
    queryFn: () => api<{ activity: Activity[] }>(`/tasks/${taskId}/activity`).then((r) => r.activity),
  });

/** Insert or replace a task in the cached board, keeping column counts right. Newer versions win. */
export function upsertBoardTask(board: Board | undefined, task: Task): Board | undefined {
  if (!board) return board;
  const prev = board.tasks.find((t) => t.id === task.id);
  if (prev && prev.version > task.version) return board;
  const counts = { ...board.counts };
  if (prev) counts[prev.status]--;
  counts[task.status]++;
  const tasks = prev ? board.tasks.map((t) => (t.id === task.id ? task : t)) : [task, ...board.tasks];
  return { tasks, counts };
}

export function removeBoardTask(board: Board | undefined, taskId: string): Board | undefined {
  if (!board) return board;
  const prev = board.tasks.find((t) => t.id === taskId);
  if (!prev) return board;
  return { tasks: board.tasks.filter((t) => t.id !== taskId), counts: { ...board.counts, [prev.status]: board.counts[prev.status] - 1 } };
}

/** Keep a task's comment count in step on the board card and in the open sheet. */
export function bumpCommentCount(qc: QueryClient, projectId: string, taskId: string, delta: number) {
  const bump = (t: Task) => (t.id === taskId ? { ...t, commentCount: Math.max(0, t.commentCount + delta) } : t);
  qc.setQueryData<Board>(qk.board(projectId), (b) => (b ? { ...b, tasks: b.tasks.map(bump) } : b));
  qc.setQueryData<Task>(qk.task(taskId), (t) => (t ? bump(t) : t));
}

/**
 * Add a comment to the cache once, whoever reports it first (our own POST or the
 * socket echo), and count it exactly once.
 */
export function addCommentToCache(qc: QueryClient, projectId: string, taskId: string, comment: Comment) {
  const list = qc.getQueryData<Comment[]>(qk.comments(taskId));
  if (list?.some((c) => c.id === comment.id)) return;
  if (list) qc.setQueryData<Comment[]>(qk.comments(taskId), [...list, comment]);
  bumpCommentCount(qc, projectId, taskId, 1);
}

export function removeCommentFromCache(qc: QueryClient, projectId: string, taskId: string, commentId: string) {
  const list = qc.getQueryData<Comment[]>(qk.comments(taskId));
  if (!list) {
    // Not loaded here, so we can't tell whether it was counted: ask the server.
    void qc.invalidateQueries({ queryKey: qk.board(projectId) });
    void qc.invalidateQueries({ queryKey: qk.task(taskId) });
    return;
  }
  if (!list.some((c) => c.id === commentId)) return;
  qc.setQueryData<Comment[]>(qk.comments(taskId), list.filter((c) => c.id !== commentId));
  bumpCommentCount(qc, projectId, taskId, -1);
}

export function useTaskCacheWriter(projectId: string) {
  const qc = useQueryClient();
  return (task: Task) => {
    qc.setQueryData<Board>(qk.board(projectId), (b) => upsertBoardTask(b, task));
    qc.setQueryData<Task>(qk.task(task.id), (prev) => (prev && prev.version > task.version ? prev : task));
  };
}

export function useMoveTask(wsId: string, projectId: string) {
  const qc = useQueryClient();
  const write = useTaskCacheWriter(projectId);
  return useMutation({
    mutationFn: (v: { task: Task; status: TaskStatus; afterId: string | null; beforeId: string | null; position: number }) =>
      api<{ task: Task }>(`${P(wsId, projectId)}/tasks/${v.task.id}/move`, {
        method: 'POST',
        body: { status: v.status, afterId: v.afterId, beforeId: v.beforeId },
      }).then((r) => r.task),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: qk.board(projectId) });
      const snapshot = qc.getQueryData<Board>(qk.board(projectId));
      const optimistic: Task = {
        ...v.task,
        status: v.status,
        position: v.position,
        completedAt: v.status === 'DONE' ? (v.task.completedAt ?? new Date().toISOString()) : null,
      };
      qc.setQueryData<Board>(qk.board(projectId), (b) => upsertBoardTask(b, optimistic));
      return { snapshot };
    },
    onError: (_e, _v, ctx) => ctx?.snapshot && qc.setQueryData(qk.board(projectId), ctx.snapshot),
    onSuccess: write,
  });
}

// ─── Labels ──────────────────────────────────────────────────────────────────

export function useCreateLabel(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; color: string }) =>
      api<{ label: Label }>(`/workspaces/${wsId}/labels`, { method: 'POST', body }).then((r) => r.label),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.workspace(wsId) }),
  });
}

// ─── Notifications ───────────────────────────────────────────────────────────

export const useNotifications = (enabled = true) =>
  useQuery({
    queryKey: qk.notifications,
    queryFn: () => api<{ notifications: Notification[]; unreadCount: number }>('/notifications?limit=30'),
    enabled,
    staleTime: 60_000,
  });

// ─── Insights ────────────────────────────────────────────────────────────────

export const useInsights = (wsId: string, projectId: string, days: number) =>
  useQuery({
    queryKey: qk.insights(projectId, days),
    queryFn: () => api<Insights>(`${P(wsId, projectId)}/insights?days=${days}`),
    placeholderData: (prev) => prev,
  });

export const useHistory = (wsId: string, projectId: string) =>
  useQuery({
    queryKey: qk.history(projectId),
    queryFn: () => api<History>(`${P(wsId, projectId)}/insights/history`),
    staleTime: 0,
  });

// ─── Integrations & roadmap ──────────────────────────────────────────────────

export const useGithub = (wsId: string, projectId: string) =>
  useQuery({
    queryKey: qk.github(projectId),
    queryFn: () => api<{ integration: GithubIntegration | null; projectKey: string }>(`${P(wsId, projectId)}/github`),
  });

export const useFeedback = (wsId: string, projectId: string) =>
  useQuery({
    queryKey: qk.feedback(projectId),
    queryFn: () => api<{ feedback: FeedbackItem[] }>(`${P(wsId, projectId)}/feedback?status=NEW`).then((r) => r.feedback),
  });

export const projectPath = P;
