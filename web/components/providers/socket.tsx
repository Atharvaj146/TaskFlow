'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { getAccessToken, refreshAccessToken, subscribeAccessToken } from '@/lib/api';
import { addCommentToCache, markTaskDeleted, qk, removeBoardTask, removeCommentFromCache, upsertBoardTask } from '@/lib/queries';
import type { Board, Comment, Notification, Task } from '@/lib/types';
import { useAuth } from './auth';

type TaskEvent = { task: Task; projectId: string; workspaceId: string; actorId: string | null };
type CommentEvent = { comment: Comment; taskId: string; projectId: string };

/** Workspace ids the user just left or deleted themselves (no "lost access" error for those). */
export const leavingWorkspaces = new Set<string>();

const SocketContext = createContext<{ connected: boolean }>({ connected: false });

/**
 * One socket per signed-in tab. Every server event is folded straight into the
 * React Query cache, so any screen showing that data re-renders in place.
 */
export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const router = useRouter();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!user) return;
    const url = process.env.NEXT_PUBLIC_SOCKET_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
    const socket: Socket = io(url, {
      auth: (cb) => cb({ token: getAccessToken() }),
      transports: ['websocket', 'polling'],
      withCredentials: true,
    });

    let disposed = false;
    const reconnectWithFreshToken = async () => {
      if ((await refreshAccessToken()) && !disposed && !socket.connected) socket.connect();
    };

    socket.on('connect', () => {
      setConnected(true);
      // Anything could have changed while we were offline.
      qc.invalidateQueries({
        predicate: (q) => ['board', 'task', 'comments', 'notifications', 'workspace'].includes(String(q.queryKey[0])),
      });
    });
    socket.on('disconnect', (reason) => {
      setConnected(false);
      if (reason === 'io server disconnect') void reconnectWithFreshToken();
    });
    socket.on('connect_error', (err) => {
      if (/^unauthorized/i.test(err.message)) void reconnectWithFreshToken();
    });
    socket.on('session:expired', () => void reconnectWithFreshToken());

    const apply = (created: boolean) => ({ task, projectId }: TaskEvent) => {
      const board = qc.getQueryData<Board>(qk.board(projectId));
      if (board && !created && !board.tasks.some((t) => t.id === task.id)) {
        // An older Done task outside the loaded window changed: refetch rather than guess counts.
        void qc.invalidateQueries({ queryKey: qk.board(projectId) });
      } else {
        qc.setQueryData<Board>(qk.board(projectId), (b) => upsertBoardTask(b, task));
      }
      qc.setQueryData<Task>(qk.task(task.id), (prev) => (prev && prev.version > task.version ? prev : task));
      void qc.invalidateQueries({ queryKey: qk.taskActivity(task.id) });
      refreshProjectViews(projectId);
    };
    // Insights and the workspace feed are derived views: refetch them in the background.
    const refreshProjectViews = (projectId: string) => {
      void qc.invalidateQueries({ queryKey: ['insights', projectId] });
      void qc.invalidateQueries({ queryKey: qk.history(projectId) });
      void qc.invalidateQueries({ queryKey: ['ws-activity'] });
    };

    socket.on('task:created', apply(true));
    socket.on('task:updated', apply(false));
    socket.on('task:moved', apply(false));
    socket.on('task:deleted', ({ taskId, projectId, workspaceId }: { taskId: string; projectId: string; workspaceId: string }) => {
      qc.setQueryData<Board>(qk.board(projectId), (b) => removeBoardTask(b, taskId));
      markTaskDeleted(qc, taskId);
      void qc.invalidateQueries({ queryKey: qk.projects(workspaceId) });
      refreshProjectViews(projectId);
    });

    socket.on('comment:created', ({ comment, taskId, projectId }: CommentEvent) => {
      addCommentToCache(qc, projectId, taskId, comment);
      void qc.invalidateQueries({ queryKey: ['ws-activity'] });
    });
    socket.on('comment:updated', ({ comment, taskId }: CommentEvent) =>
      qc.setQueryData<Comment[]>(qk.comments(taskId), (list) => list?.map((c) => (c.id === comment.id ? comment : c)))
    );
    socket.on('comment:deleted', ({ commentId, taskId, projectId }: { commentId: string; taskId: string; projectId: string }) =>
      removeCommentFromCache(qc, projectId, taskId, commentId)
    );

    const refreshProjects = ({ workspaceId }: { workspaceId: string }) => {
      void qc.invalidateQueries({ queryKey: qk.projects(workspaceId) });
      void qc.invalidateQueries({ queryKey: ['project', workspaceId] });
    };
    socket.on('project:created', refreshProjects);
    socket.on('project:updated', refreshProjects);
    socket.on('project:deleted', refreshProjects);
    socket.on('feedback:created', ({ projectId, workspaceId }: { projectId: string; workspaceId: string }) => {
      void qc.invalidateQueries({ queryKey: qk.feedback(projectId) });
      void qc.invalidateQueries({ queryKey: qk.projects(workspaceId) });
    });

    socket.on('notification:new', ({ notification }: { notification: Notification }) => {
      qc.setQueryData<{ notifications: Notification[]; unreadCount: number }>(qk.notifications, (prev) =>
        prev ? { notifications: [notification, ...prev.notifications], unreadCount: prev.unreadCount + 1 } : prev
      );
      void qc.invalidateQueries({ queryKey: qk.notifications });
    });

    socket.on('workspace:updated', ({ workspace }: { workspace: { id: string } }) => {
      void qc.invalidateQueries({ queryKey: qk.workspace(workspace.id) });
      void qc.invalidateQueries({ queryKey: qk.workspaces });
    });
    // Members, roles or labels changed. Boards and tasks embed assignees and labels.
    socket.on('workspace:changed', ({ workspaceId, scope }: { workspaceId: string; scope: 'members' | 'labels' }) => {
      void qc.invalidateQueries({ queryKey: qk.workspace(workspaceId) });
      void qc.invalidateQueries({ queryKey: qk.workspaces });
      if (scope === 'members') void qc.invalidateQueries({ queryKey: qk.invites(workspaceId) });
      void qc.invalidateQueries({ queryKey: ['board'] });
      void qc.invalidateQueries({ queryKey: ['task'] });
      void qc.invalidateQueries({ queryKey: ['ws-activity'] });
    });
    socket.on('board:changed', ({ projectId }: { projectId: string }) => {
      void qc.invalidateQueries({ queryKey: qk.board(projectId) });
      void qc.invalidateQueries({ queryKey: ['task'] });
      refreshProjectViews(projectId);
    });

    socket.on('workspace:access_revoked', ({ workspaceId }: { workspaceId: string }) => {
      void qc.invalidateQueries({ queryKey: qk.workspaces });
      qc.removeQueries({ queryKey: qk.workspace(workspaceId) });
      const byMe = leavingWorkspaces.delete(workspaceId);
      if (!byMe && window.location.pathname.startsWith(`/w/${workspaceId}`)) {
        toast.error('You no longer have access to that workspace');
        router.replace('/dashboard');
      }
    });

    // The socket never outlives auth: drop it when the token goes, and bring it
    // back as soon as a fresh token arrives (e.g. after a transient failure).
    const unsubscribe = subscribeAccessToken((token) => {
      if (!token) socket.disconnect();
      else if (!socket.connected && !disposed) socket.connect();
    });

    return () => {
      disposed = true;
      unsubscribe();
      socket.removeAllListeners();
      socket.disconnect();
      setConnected(false);
    };
  }, [user?.id, qc, router]); // eslint-disable-line react-hooks/exhaustive-deps

  return <SocketContext.Provider value={{ connected }}>{children}</SocketContext.Provider>;
}

export const useSocketStatus = () => useContext(SocketContext);
