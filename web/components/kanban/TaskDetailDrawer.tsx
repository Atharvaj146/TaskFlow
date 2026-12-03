'use client';

import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Clock,
  Loader2,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { useToast } from '@/components/ui/ToastProvider';
import {
  ActivityLog,
  Priority,
  Task,
  TaskStatus,
  WorkspaceMember,
} from '@/types';
import { PRIORITY_CONFIG, STATUS_LABELS } from './constants';

interface TaskDetailDrawerProps {
  task: Task | null;
  workspaceId: string;
  projectId: string;
  members: WorkspaceMember[];
  canModify: boolean;
  activityRefreshKey: number;
  onClose: () => void;
  onOptimisticStatusChange: (taskId: string, newStatus: TaskStatus) => Promise<void>;
  onTaskUpdated: (updated: Task) => void;
  onTaskDeleted: (taskId: string) => void;
}

function renderActivityDescription(entry: ActivityLog): React.ReactNode {
  const actor = entry.user?.name ?? entry.user?.email ?? 'Someone';
  const meta = entry.metadata ?? {};

  if (entry.action === 'task.created') {
    return (
      <span>
        <span className="font-semibold text-slate-900">{actor}</span> created this task
      </span>
    );
  }

  if (entry.action === 'task.status_changed') {
    const from = typeof meta['from'] === 'string' ? (meta['from'] as TaskStatus) : null;
    const to = typeof meta['to'] === 'string' ? (meta['to'] as TaskStatus) : null;
    return (
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-slate-900">{actor}</span>
        <span>moved status</span>
        {from && (
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
            {STATUS_LABELS[from] ?? from}
          </span>
        )}
        <ArrowRight className="h-3 w-3 text-slate-400" />
        {to && (
          <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[11px] font-semibold text-brand-700">
            {STATUS_LABELS[to] ?? to}
          </span>
        )}
      </span>
    );
  }

  if (entry.action === 'task.updated') {
    const changes = meta['changes'] as Record<string, unknown> | undefined;
    const changedKeys = changes ? Object.keys(changes) : [];
    return (
      <span>
        <span className="font-semibold text-slate-900">{actor}</span> updated{' '}
        {changedKeys.length > 0 ? (
          <span className="font-medium text-slate-800">{changedKeys.join(', ')}</span>
        ) : (
          'task details'
        )}
      </span>
    );
  }

  if (entry.action === 'task.deleted') {
    return (
      <span>
        <span className="font-semibold text-slate-900">{actor}</span> deleted this task
      </span>
    );
  }

  return (
    <span>
      <span className="font-semibold text-slate-900">{actor}</span> performed{' '}
      <span className="font-mono text-xs">{entry.action}</span>
    </span>
  );
}

export function TaskDetailDrawer({
  task,
  workspaceId,
  projectId,
  members,
  canModify,
  activityRefreshKey,
  onClose,
  onOptimisticStatusChange,
  onTaskUpdated,
  onTaskDeleted,
}: TaskDetailDrawerProps) {
  const toast = useToast();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('MEDIUM');
  const [assigneeId, setAssigneeId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [activity, setActivity] = useState<ActivityLog[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setDescription(task.description ?? '');
    setPriority(task.priority);
    setAssigneeId(task.assigneeId ?? '');
    setDueDate(task.dueDate ? task.dueDate.slice(0, 10) : '');
  }, [task]);

  useEffect(() => {
    if (!task) return;
    const taskId = task.id;
    let active = true;

    async function loadActivity() {
      setLoadingActivity(true);
      try {
        const data = await apiFetch<{ activity: ActivityLog[] }>(`/tasks/${taskId}/activity`);
        if (active) {
          setActivity(data.activity);
        }
      } catch {
        if (active) setActivity([]);
      } finally {
        if (active) setLoadingActivity(false);
      }
    }

    loadActivity();
    return () => {
      active = false;
    };
  }, [task?.id, activityRefreshKey, localRefresh]);

  if (!task) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!task) return;
    setSaving(true);

    try {
      const data = await apiFetch<{ task: Task }>(
        `/workspaces/${workspaceId}/projects/${projectId}/tasks/${task.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim() || null,
            priority,
            assigneeId: assigneeId || null,
            dueDate: dueDate ? new Date(dueDate).toISOString() : null,
          }),
        }
      );
      onTaskUpdated(data.task);
      setLocalRefresh((n) => n + 1);
      toast.success('Task saved');
    } catch (err) {
      toast.error(
        'Failed to update task',
        err instanceof ApiError ? err.message : 'Something went wrong'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!task) return;
    setDeleting(true);

    try {
      await apiFetch(
        `/workspaces/${workspaceId}/projects/${projectId}/tasks/${task.id}`,
        { method: 'DELETE' }
      );
      toast.success('Task deleted', task.title);
      onTaskDeleted(task.id);
    } catch (err) {
      toast.error(
        'Failed to delete task',
        err instanceof ApiError ? err.message : 'Something went wrong'
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Drawer Panel */}
      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span
              className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${PRIORITY_CONFIG[task.priority].badgeClass}`}
            >
              {PRIORITY_CONFIG[task.priority].label}
            </span>
            <span className="font-mono text-xs text-slate-400">#{task.id.slice(-6)}</span>
          </div>

          <div className="flex items-center gap-1.5">
            {canModify && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                title="Delete task"
              >
                {deleting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                Delete
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close drawer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {!canModify && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800">
              You have VIEWER access. Changes made here will be rejected by the server.
            </div>
          )}

          {/* Optimistic Status Selector */}
          <div>
            <label
              htmlFor="drawer-status"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400"
            >
              Status
            </label>
            <select
              id="drawer-status"
              value={task.status}
              onChange={(e) => onOptimisticStatusChange(task.id, e.target.value as TaskStatus)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            >
              <option value="TODO">To Do</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="IN_REVIEW">In Review</option>
              <option value="DONE">Done</option>
            </select>
          </div>

          {/* Editable Details Form */}
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label htmlFor="drawer-title" className="mb-1.5 block text-sm font-medium text-slate-700">
                Title
              </label>
              <input
                id="drawer-title"
                type="text"
                required
                disabled={!canModify}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-900 disabled:bg-slate-50 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>

            <div>
              <label htmlFor="drawer-desc" className="mb-1.5 block text-sm font-medium text-slate-700">
                Description
              </label>
              <textarea
                id="drawer-desc"
                rows={4}
                disabled={!canModify}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add details..."
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 disabled:bg-slate-50 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="drawer-priority"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Priority
                </label>
                <select
                  id="drawer-priority"
                  disabled={!canModify}
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50 focus:border-brand-500 focus:outline-none"
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="URGENT">Urgent</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="drawer-assignee"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Assignee
                </label>
                <select
                  id="drawer-assignee"
                  disabled={!canModify}
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50 focus:border-brand-500 focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {members.map((m) =>
                    m.user ? (
                      <option key={m.user.id} value={m.user.id}>
                        {m.user.name}
                      </option>
                    ) : null
                  )}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="drawer-due" className="mb-1.5 block text-sm font-medium text-slate-700">
                Due Date
              </label>
              <input
                id="drawer-due"
                type="date"
                disabled={!canModify}
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50 focus:border-brand-500 focus:outline-none"
              />
            </div>

            {canModify && (
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Save Changes
                </button>
              </div>
            )}
          </form>

          {/* ActivityLog Audit Trail */}
          <section className="border-t border-slate-200 pt-5">
            <div className="mb-3 flex items-center gap-2">
              <Activity className="h-4 w-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900">Activity Log</h3>
            </div>

            {loadingActivity ? (
              <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
                Loading history...
              </div>
            ) : activity.length === 0 ? (
              <p className="text-xs text-slate-400">No activity recorded yet.</p>
            ) : (
              <ol className="space-y-3">
                {activity.map((entry) => (
                  <li key={entry.id} className="flex items-start gap-3 text-xs">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-700">
                      {(entry.user?.name ?? 'U').charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-slate-600">{renderActivityDescription(entry)}</div>
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400">
                        <Clock className="h-3 w-3" />
                        {new Date(entry.createdAt).toLocaleString()}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
