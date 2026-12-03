'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, Plus } from 'lucide-react';
import { useAuth } from '@/components/auth/AuthProvider';
import { useToast } from '@/components/ui/ToastProvider';
import {
  TaskCreatedPayload,
  TaskDeletedPayload,
  TaskMovedPayload,
  TaskUpdatedPayload,
  useSocket,
} from '@/components/socket/SocketProvider';
import { apiFetch, ApiError } from '@/lib/api';
import {
  PaginationMeta,
  Project,
  Role,
  Task,
  TaskStatus,
  Workspace,
} from '@/types';
import { AppShell } from '@/components/layout/AppShell';
import { FilterBar, TaskFilters } from '@/components/kanban/FilterBar';
import { KanbanBoard } from '@/components/kanban/KanbanBoard';
import { CreateTaskModal } from '@/components/kanban/CreateTaskModal';
import { TaskDetailDrawer } from '@/components/kanban/TaskDetailDrawer';

const INITIAL_FILTERS: TaskFilters = {
  search: '',
  status: '',
  priority: '',
  assigneeId: '',
};

export default function ProjectKanbanPage() {
  const params = useParams<{ workspaceId: string; projectId: string }>();
  const { workspaceId, projectId } = params;
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const { socket, isConnected } = useSocket();
  const toast = useToast();

  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project | null>(null);

  const [tasks, setTasks] = useState<Task[]>([]);
  const tasksRef = useRef<Task[]>(tasks);
  tasksRef.current = tasks;
  const [pagination, setPagination] = useState<PaginationMeta>({
    nextCursor: null,
    hasMore: false,
    limit: 50,
  });

  const [filters, setFilters] = useState<TaskFilters>(INITIAL_FILTERS);
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [loadingPage, setLoadingPage] = useState(true);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createDefaultStatus, setCreateDefaultStatus] = useState<TaskStatus>('TODO');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const selectedTaskIdRef = useRef<string | null>(null);
  selectedTaskIdRef.current = selectedTaskId;
  const [activityRefreshKey, setActivityRefreshKey] = useState(0);

  const filtersRef = useRef<TaskFilters>(filters);
  filtersRef.current = filters;
  const debouncedSearchRef = useRef(debouncedSearch);
  debouncedSearchRef.current = debouncedSearch;

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(filters.search.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [filters.search]);

  // Load workspace & project metadata
  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }

    let active = true;
    async function loadMeta() {
      setLoadingPage(true);
      setError(null);
      try {
        const [wsRes, listRes, projRes] = await Promise.all([
          apiFetch<{ workspace: Workspace }>(`/workspaces/${workspaceId}`),
          apiFetch<{ projects: Project[] }>(`/workspaces/${workspaceId}/projects`),
          apiFetch<{ project: Project }>(`/workspaces/${workspaceId}/projects/${projectId}`),
        ]);
        if (!active) return;
        setWorkspace(wsRes.workspace);
        setProjects(listRes.projects);
        setProject(projRes.project);
      } catch (err) {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Failed to load project');
      } finally {
        if (active) setLoadingPage(false);
      }
    }

    loadMeta();
    return () => {
      active = false;
    };
  }, [authLoading, user, workspaceId, projectId, router]);

  const buildTaskQuery = useCallback(
    (cursor?: string) => {
      const qs = new URLSearchParams();
      qs.set('limit', '50');
      if (filters.status) qs.set('status', filters.status);
      if (filters.priority) qs.set('priority', filters.priority);
      if (filters.assigneeId) qs.set('assigneeId', filters.assigneeId);
      if (debouncedSearch) qs.set('search', debouncedSearch);
      if (cursor) qs.set('cursor', cursor);
      return qs.toString();
    },
    [filters.status, filters.priority, filters.assigneeId, debouncedSearch]
  );

  // Load filtered tasks whenever filters change
  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;

    async function loadTasks() {
      setLoadingTasks(true);
      try {
        const query = buildTaskQuery();
        const data = await apiFetch<{ tasks: Task[]; pagination: PaginationMeta }>(
          `/workspaces/${workspaceId}/projects/${projectId}/tasks?${query}`
        );
        if (!active) return;
        setTasks(data.tasks);
        setPagination(data.pagination);
      } catch (err) {
        if (active && err instanceof ApiError) {
          toast.error('Failed to load tasks', err.message);
        }
      } finally {
        if (active) setLoadingTasks(false);
      }
    }

    loadTasks();
    return () => {
      active = false;
    };
  }, [authLoading, user, workspaceId, projectId, buildTaskQuery]);

  // Subscribe to real-time Socket.IO task events for this workspace/project
  useEffect(() => {
    if (!socket) return;

    const matchesCurrentFilters = (task: Task): boolean => {
      const f = filtersRef.current;
      const q = debouncedSearchRef.current.toLowerCase();
      if (f.status && task.status !== f.status) return false;
      if (f.priority && task.priority !== f.priority) return false;
      if (f.assigneeId) {
        if (f.assigneeId === 'unassigned' && task.assigneeId !== null) return false;
        if (f.assigneeId !== 'unassigned' && task.assigneeId !== f.assigneeId) return false;
      }
      if (q) {
        const hay = `${task.title} ${task.description ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    };

    const handleTaskCreated = (payload: TaskCreatedPayload) => {
      if (payload.projectId !== projectId) return;
      if (!matchesCurrentFilters(payload.task)) return;

      setTasks((prev) => {
        // Deduplicate by task.id so cards created by the current user never duplicate
        if (prev.some((t) => t.id === payload.task.id)) {
          return prev;
        }
        return [payload.task, ...prev];
      });
    };

    const handleTaskMovedOrUpdated = (payload: TaskMovedPayload | TaskUpdatedPayload) => {
      if (payload.projectId !== projectId) return;

      setTasks((prev) => {
        const exists = prev.some((t) => t.id === payload.task.id);
        const stillMatches = matchesCurrentFilters(payload.task);

        if (exists && !stillMatches) {
          return prev.filter((t) => t.id !== payload.task.id);
        }
        if (!exists && stillMatches) {
          return [payload.task, ...prev];
        }
        return prev.map((t) => (t.id === payload.task.id ? payload.task : t));
      });

      if (selectedTaskIdRef.current === payload.task.id) {
        setActivityRefreshKey((k) => k + 1);
      }
    };

    const handleTaskDeleted = (payload: TaskDeletedPayload) => {
      if (payload.projectId !== projectId) return;

      setTasks((prev) => prev.filter((t) => t.id !== payload.taskId));
      if (selectedTaskIdRef.current === payload.taskId) {
        setSelectedTaskId(null);
        if (payload.actorId !== user?.id) {
          toast.info('Task deleted', 'This task was removed by another member.');
        }
      }
    };

    socket.on('task:created', handleTaskCreated);
    socket.on('task:moved', handleTaskMovedOrUpdated);
    socket.on('task:updated', handleTaskMovedOrUpdated);
    socket.on('task:deleted', handleTaskDeleted);

    return () => {
      socket.off('task:created', handleTaskCreated);
      socket.off('task:moved', handleTaskMovedOrUpdated);
      socket.off('task:updated', handleTaskMovedOrUpdated);
      socket.off('task:deleted', handleTaskDeleted);
    };
  }, [socket, projectId, user?.id, toast]);

  async function handleLoadMore() {
    if (!pagination.nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const query = buildTaskQuery(pagination.nextCursor);
      const data = await apiFetch<{ tasks: Task[]; pagination: PaginationMeta }>(
        `/workspaces/${workspaceId}/projects/${projectId}/tasks?${query}`
      );
      setTasks((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const uniqueNew = data.tasks.filter((t) => !existingIds.has(t.id));
        return [...prev, ...uniqueNew];
      });
      setPagination(data.pagination);
    } catch (err) {
      toast.error(
        'Could not load more tasks',
        err instanceof ApiError ? err.message : 'Something went wrong'
      );
    } finally {
      setLoadingMore(false);
    }
  }

  /**
   * Optimistic UI Update:
   * Immediately updates React state on card drop or status change, sends PATCH
   * in the background, and smoothly reverts + shows an error toast if it fails.
   */
  async function handleOptimisticMoveTask(taskId: string, newStatus: TaskStatus) {
    const currentTask = tasksRef.current.find((t) => t.id === taskId);
    if (!currentTask || currentTask.status === newStatus) return;
    const previousStatus = currentTask.status;

    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, status: newStatus } : t))
    );

    try {
      const data = await apiFetch<{ task: Task }>(
        `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: newStatus }),
        }
      );

      setTasks((prev) => prev.map((t) => (t.id === taskId ? data.task : t)));
      setActivityRefreshKey((k) => k + 1);
    } catch (err) {
      // Smoothly revert this task back to its previous status
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, status: previousStatus } : t))
      );
      const message =
        err instanceof ApiError
          ? err.message
          : 'Network error while updating status';
      toast.error('Status update reverted', message);
    }
  }

  const currentMember = workspace?.members.find(
    (m) => m.user?.id === user?.id || m.userId === user?.id
  );
  const currentRole: Role | undefined = currentMember?.role;
  const canModify = currentRole === 'ADMIN' || currentRole === 'MEMBER';

  const selectedTask = tasks.find((t) => t.id === selectedTaskId) ?? null;

  if (authLoading || loadingPage) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-8 w-8 animate-spin text-brand-600" />
      </div>
    );
  }

  if (error || !workspace || !project) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6 text-center">
        <p className="text-lg font-semibold text-slate-900">Unable to load project</p>
        <p className="mt-1 text-sm text-red-600">{error ?? 'Project not found'}</p>
        <Link
          href={`/workspaces/${workspaceId}`}
          className="mt-4 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          Back to Workspace
        </Link>
      </div>
    );
  }

  return (
    <AppShell
      workspaceId={workspaceId}
      workspaceName={workspace.name}
      activeProjectId={projectId}
      projects={projects}
      currentRole={currentRole}
      onProjectCreated={(proj) => setProjects((prev) => [proj, ...prev])}
      onWorkspaceUpdated={(updated) => setWorkspace(updated)}
    >
      <div className="flex flex-col gap-5 px-4 py-6 sm:px-6 lg:px-8">
        {/* Top Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link
              href={`/workspaces/${workspaceId}`}
              className="mb-1.5 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {workspace.name}
            </Link>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                {project.name}
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  isConnected
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-slate-100 text-slate-500 border border-slate-200'
                }`}
                title={isConnected ? 'Real-time updates connected' : 'Connecting to real-time updates...'}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isConnected ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                {isConnected ? 'Live' : 'Offline'}
              </span>
              {currentRole === 'VIEWER' && (
                <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  Read-only (Viewer)
                </span>
              )}
            </div>
            {project.description && (
              <p className="mt-1 text-sm text-slate-500">{project.description}</p>
            )}
          </div>

          {canModify && (
            <button
              type="button"
              onClick={() => {
                setCreateDefaultStatus('TODO');
                setCreateOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" />
              New Task
            </button>
          )}
        </div>

        {/* Filter Bar */}
        <FilterBar
          filters={filters}
          members={workspace.members}
          onChange={setFilters}
          onReset={() => setFilters(INITIAL_FILTERS)}
        />

        {/* Kanban Board */}
        {loadingTasks ? (
          <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-200 bg-white">
            <Loader2 className="h-6 w-6 animate-spin text-brand-600" />
            <span className="ml-2 text-sm text-slate-500">Loading tasks...</span>
          </div>
        ) : (
          <KanbanBoard
            tasks={tasks}
            canCreate={canModify}
            onMoveTask={handleOptimisticMoveTask}
            onAddTask={(status) => {
              setCreateDefaultStatus(status);
              setCreateOpen(true);
            }}
            onSelectTask={(task) => setSelectedTaskId(task.id)}
          />
        )}

        {/* Cursor Pagination Load More */}
        {pagination.hasMore && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={loadingMore}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
            >
              {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
              Load more tasks
            </button>
          </div>
        )}
      </div>

      {/* Create Task Modal */}
      <CreateTaskModal
        workspaceId={workspaceId}
        projectId={projectId}
        defaultStatus={createDefaultStatus}
        members={workspace.members}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(created) => {
          setCreateOpen(false);
          setTasks((prev) =>
            prev.some((t) => t.id === created.id) ? prev : [created, ...prev]
          );
        }}
      />

      {/* Slide-over Task Detail & ActivityLog Drawer */}
      <TaskDetailDrawer
        task={selectedTask}
        workspaceId={workspaceId}
        projectId={projectId}
        members={workspace.members}
        canModify={canModify}
        activityRefreshKey={activityRefreshKey}
        onClose={() => setSelectedTaskId(null)}
        onOptimisticStatusChange={handleOptimisticMoveTask}
        onTaskUpdated={(updated) => {
          setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
        }}
        onTaskDeleted={(deletedId) => {
          setSelectedTaskId(null);
          setTasks((prev) => prev.filter((t) => t.id !== deletedId));
        }}
      />
    </AppShell>
  );
}
