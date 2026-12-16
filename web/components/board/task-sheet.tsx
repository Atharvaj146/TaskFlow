'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { GitMerge, GitPullRequest, Globe, Link2, MoreHorizontal, Trash2, X } from 'lucide-react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { STATUS_META, PRIORITY_META } from '@/lib/constants';
import { useAuth } from '@/components/providers/auth';
import { useMyRole } from '@/lib/hooks';
import {
  addCommentToCache,
  markTaskDeleted,
  projectPath,
  qk,
  removeBoardTask,
  removeCommentFromCache,
  useComments,
  useTask,
  useTaskActivity,
  useTaskCacheWriter,
  useTaskDeleted,
  useWorkspace,
} from '@/lib/queries';
import type { Activity, Board, Comment, Member, Task } from '@/lib/types';
import { cn, formatDateTime, timeAgo } from '@/lib/utils';
import { Avatar, Skeleton } from '@/components/ui/atoms';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/dialog';
import { Menu, MenuContent, MenuItem, MenuTrigger, Tooltip } from '@/components/ui/menu';
import { ConfirmDialog } from '@/components/app/dialogs';
import { AssigneePicker, DueDatePicker, LabelsPicker, PriorityPicker, StatusPicker } from './pickers';

type Patch = Partial<Pick<Task, 'title' | 'description' | 'status' | 'priority' | 'assigneeId' | 'dueDate' | 'isPublic'>> & { labelIds?: string[] };

export function TaskSheet({
  workspaceId,
  projectId,
  taskId,
  roadmapEnabled,
  onClose,
}: {
  workspaceId: string;
  projectId: string;
  taskId: string | null;
  roadmapEnabled: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet open={Boolean(taskId)} onOpenChange={(o) => !o && onClose()} title="Task details">
      {taskId && <TaskDetail key={taskId} workspaceId={workspaceId} projectId={projectId} taskId={taskId} roadmapEnabled={roadmapEnabled} onClose={onClose} />}
    </Sheet>
  );
}

function TaskDetail({
  workspaceId,
  projectId,
  taskId,
  roadmapEnabled,
  onClose,
}: {
  workspaceId: string;
  projectId: string;
  taskId: string;
  roadmapEnabled: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { canEdit, isAdmin } = useMyRole(workspaceId);
  const { data: workspace } = useWorkspace(workspaceId);
  const { data: task, error, isLoading } = useTask(workspaceId, projectId, taskId);
  const write = useTaskCacheWriter(projectId);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tab, setTab] = useState<'comments' | 'activity'>('comments');

  const deleted = useTaskDeleted(taskId);
  const queue = useRef<Promise<void>>(Promise.resolve());

  // Saves run one after another and each sends the newest known version, so a
  // quick second edit never collides with our own first one.
  const send = async (patch: Patch) => {
    const current = qc.getQueryData<Task>(qk.task(taskId)) ?? task;
    if (!current) return;
    try {
      const { task: updated } = await api<{ task: Task }>(`${projectPath(workspaceId, projectId)}/tasks/${taskId}`, {
        method: 'PATCH',
        body: { ...patch, version: current.version },
      });
      write(updated);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const latest = (err.details as { task?: Task } | undefined)?.task;
        if (latest) write(latest);
        toast.warning('Someone else just edited this task', { description: 'You are now looking at their latest version. Re-apply your change if it is still needed.' });
      } else toast.error(errorMessage(err));
    }
  };
  const save = (patch: Patch) => {
    queue.current = queue.current.then(() => send(patch));
    return queue.current;
  };

  const remove = async () => {
    await api(`${projectPath(workspaceId, projectId)}/tasks/${taskId}`, { method: 'DELETE' });
    qc.setQueryData<Board>(qk.board(projectId), (b) => removeBoardTask(b, taskId));
    markTaskDeleted(qc, taskId);
    toast.success(`Deleted ${task?.key ?? 'task'}`);
    onClose();
  };

  if (deleted && !confirmDelete) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        This task was deleted.
        <Button size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        {error instanceof ApiError && error.status === 404 ? 'This task was deleted.' : errorMessage(error)}
        <Button size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    );
  }
  if (isLoading || !task) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  // The API only lets editors delete (admins always, members their own tasks).
  const canDelete = isAdmin || (canEdit && task.creatorId === user?.id);
  const members = workspace?.members ?? [];
  const property = 'grid grid-cols-[96px_1fr] items-center gap-2 text-sm';
  const propertyLabel = 'text-muted-foreground';

  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <span className="font-mono text-xs text-muted-foreground">{task.key}</span>
        <span className="flex-1" />
        <Tooltip content="Copy link">
          <Button
            size="icon"
            variant="ghost"
            onClick={() => {
              void navigator.clipboard.writeText(`${window.location.origin}/w/${workspaceId}/p/${projectId}?task=${task.id}`);
              toast.success('Link copied');
            }}
          >
            <Link2 className="h-4 w-4" />
          </Button>
        </Tooltip>
        {canDelete && (
          <Menu>
            <MenuTrigger asChild>
              <Button size="icon" variant="ghost" aria-label="More actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem danger onSelect={() => setConfirmDelete(true)}>
                <Trash2 className="h-4 w-4" /> Delete task
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
        <Button size="icon" variant="ghost" onClick={onClose} aria-label="Close">
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <div className="px-6 pb-4 pt-5">
          <EditableTitle value={task.title} disabled={!canEdit} onSave={(title) => save({ title })} />
          <EditableDescription value={task.description ?? ''} disabled={!canEdit} onSave={(description) => save({ description: description || null })} />
        </div>

        <div className="mx-6 space-y-1.5 rounded-lg border bg-subtle p-3">
          <div className={property}>
            <span className={propertyLabel}>Status</span>
            <div>
              <StatusPicker value={task.status} disabled={!canEdit} onChange={(status) => save({ status })} />
            </div>
          </div>
          <div className={property}>
            <span className={propertyLabel}>Priority</span>
            <div>
              <PriorityPicker value={task.priority} disabled={!canEdit} onChange={(priority) => save({ priority })} />
            </div>
          </div>
          <div className={property}>
            <span className={propertyLabel}>Assignee</span>
            <div>
              <AssigneePicker value={task.assigneeId} members={members} disabled={!canEdit} onChange={(assigneeId) => save({ assigneeId })} />
            </div>
          </div>
          <div className={property}>
            <span className={propertyLabel}>Labels</span>
            <div>
              <LabelsPicker
                workspaceId={workspaceId}
                value={task.labels}
                labels={workspace?.labels ?? []}
                disabled={!canEdit}
                onChange={(labelIds) => save({ labelIds })}
              />
            </div>
          </div>
          <div className={property}>
            <span className={propertyLabel}>Due date</span>
            <div>
              <DueDatePicker value={task.dueDate} done={task.status === 'DONE'} disabled={!canEdit} onChange={(dueDate) => save({ dueDate })} />
            </div>
          </div>
          {roadmapEnabled && (
            <div className={property}>
              <span className={propertyLabel}>Roadmap</span>
              <label className={cn('flex h-7 items-center gap-2 px-2', canEdit && 'cursor-pointer')}>
                <input type="checkbox" checked={task.isPublic} disabled={!canEdit} onChange={(e) => save({ isPublic: e.target.checked })} />
                <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                {task.isPublic ? `Public · ${task.voteCount} vote${task.voteCount === 1 ? '' : 's'}` : 'Hidden from roadmap'}
              </label>
            </div>
          )}
          {task.githubLinks.length > 0 && (
            <div className="grid grid-cols-[96px_1fr] gap-2 pt-1 text-sm">
              <span className={propertyLabel}>Pull requests</span>
              <ul className="space-y-1">
                {task.githubLinks.map((l) => (
                  <li key={l.id}>
                    <a href={l.url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded px-2 py-0.5 hover:bg-muted">
                      {l.state === 'merged' ? <GitMerge className="h-3.5 w-3.5 text-violet-500" /> : <GitPullRequest className="h-3.5 w-3.5 text-emerald-500" />}
                      <span className="truncate">{l.title}</span>
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">#{l.number}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <p className="mx-6 mt-2 text-2xs text-muted-foreground">
          Created by {task.creator.name} {timeAgo(task.createdAt)} · updated {timeAgo(task.updatedAt)}
        </p>

        <div className="mt-6 border-t">
          <div className="flex gap-4 px-6">
            {(['comments', 'activity'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={cn('-mb-px border-b-2 py-2.5 text-sm capitalize', tab === t ? 'border-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}
              >
                {t}
                {t === 'comments' && task.commentCount > 0 && <span className="ml-1.5 text-xs text-muted-foreground">{task.commentCount}</span>}
              </button>
            ))}
          </div>
          <div className="px-6 py-4">
            {tab === 'comments' ? (
              <Comments workspaceId={workspaceId} projectId={projectId} task={task} members={members} canEdit={canEdit} isAdmin={isAdmin} />
            ) : (
              <TaskActivity taskId={task.id} members={members} />
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${task.key}?`}
        description="The task and its comments are removed. Its history stays in the activity log."
        onConfirm={remove}
      />
    </>
  );
}

/** Follow outside changes to `value`, but never while the person is typing. */
function useDraft(value: string) {
  const [draft, setDraft] = useState(value);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setDraft(value);
  }, [value]);
  const focusProps = {
    onFocus: () => {
      editing.current = true;
    },
  };
  const endEditing = () => {
    editing.current = false;
  };
  return { draft, setDraft, focusProps, endEditing };
}

function EditableTitle({ value, disabled, onSave }: { value: string; disabled: boolean; onSave: (v: string) => void }) {
  const { draft, setDraft, focusProps, endEditing } = useDraft(value);
  return (
    <textarea
      {...focusProps}
      value={draft}
      disabled={disabled}
      rows={1}
      maxLength={200}
      onChange={(e) => setDraft(e.target.value.replace(/\n/g, ''))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLTextAreaElement).blur();
        if (e.key === 'Escape') setDraft(value);
      }}
      onBlur={() => {
        endEditing();
        const next = draft.trim();
        if (next && next !== value) onSave(next);
        else setDraft(value);
      }}
      className="field-sizing-content w-full resize-none overflow-hidden bg-transparent text-xl font-semibold leading-tight tracking-tight outline-none disabled:text-foreground"
      aria-label="Title"
    />
  );
}

function EditableDescription({ value, disabled, onSave }: { value: string; disabled: boolean; onSave: (v: string) => void }) {
  const { draft, setDraft, focusProps, endEditing } = useDraft(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [draft]);
  return (
    <textarea
      {...focusProps}
      ref={ref}
      value={draft}
      disabled={disabled}
      maxLength={10000}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        endEditing();
        if (draft.trim() !== value.trim()) onSave(draft.trim());
      }}
      placeholder={disabled ? 'No description' : 'Add a description…'}
      className="mt-3 min-h-[60px] w-full resize-none bg-transparent text-sm leading-relaxed text-foreground/90 outline-none placeholder:text-muted-foreground/60"
      aria-label="Description"
    />
  );
}

// ─── Comments ────────────────────────────────────────────────────────────────

/** `@Name` matcher that prefers the longest name, so "@Samantha" never also mentions "Sam". */
function mentionPattern(members: Member[]) {
  const names = [...new Set(members.map((m) => m.user.name))].sort((a, b) => b.length - a.length);
  if (!names.length) return null;
  return new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))`, 'g');
}

function mentionedIds(body: string, members: Member[], selfId?: string) {
  const pattern = mentionPattern(members);
  if (!pattern) return [];
  const names = new Set([...body.matchAll(pattern)].map((m) => m[1]!.slice(1)));
  return members.filter((m) => names.has(m.user.name) && m.userId !== selfId).map((m) => m.userId);
}

function renderBody(body: string, members: Member[]) {
  const names = members.map((m) => m.user.name);
  const pattern = mentionPattern(members);
  if (!pattern) return body;
  return body.split(pattern).map((part, i) =>
    part.startsWith('@') && names.includes(part.slice(1)) ? (
      <span key={i} className="rounded bg-accent/10 px-0.5 font-medium text-accent">
        {part}
      </span>
    ) : (
      part
    )
  );
}

function Comments({
  workspaceId,
  projectId,
  task,
  members,
  canEdit,
  isAdmin,
}: {
  workspaceId: string;
  projectId: string;
  task: Task;
  members: Member[];
  canEdit: boolean;
  isAdmin: boolean;
}) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: comments, isLoading } = useComments(workspaceId, projectId, task.id);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const base = `${projectPath(workspaceId, projectId)}/tasks/${task.id}/comments`;

  const suggestions = useMemo(
    () =>
      mentionQuery === null
        ? []
        : members.filter((m) => m.userId !== user?.id && m.user.name.toLowerCase().includes(mentionQuery.toLowerCase())).slice(0, 6),
    [mentionQuery, members, user?.id]
  );

  const onChange = (value: string) => {
    setBody(value);
    const caret = inputRef.current?.selectionStart ?? value.length;
    const match = /(?:^|\s)@([\w.-]*)$/.exec(value.slice(0, caret));
    setMentionQuery(match ? match[1]! : null);
    setHighlight(0);
  };

  const insertMention = (m: Member) => {
    const el = inputRef.current;
    const caret = el?.selectionStart ?? body.length;
    const before = body.slice(0, caret).replace(/@([\w.-]*)$/, `@${m.user.name} `);
    const next = before + body.slice(caret);
    setBody(next);
    setMentionQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  };

  const submit = async () => {
    if (!body.trim() || busy) return;
    setBusy(true);
    const mentionIds = mentionedIds(body, members, user?.id);
    try {
      const { comment } = await api<{ comment: Comment }>(base, { method: 'POST', body: { body, mentionIds } });
      addCommentToCache(qc, projectId, task.id, comment);
      setBody('');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await api(`${base}/${id}`, { method: 'DELETE' });
      removeCommentFromCache(qc, projectId, task.id, id);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div>
      {isLoading ? (
        <Skeleton className="h-12 w-full" />
      ) : comments?.length ? (
        <ul className="space-y-4">
          {comments.map((c) => (
            <li key={c.id} className="group flex gap-3">
              <Avatar user={c.author} size={24} className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-medium">{c.author.name}</span>
                  <time className="text-2xs text-muted-foreground" title={formatDateTime(c.createdAt)}>
                    {timeAgo(c.createdAt)}
                  </time>
                  {((c.author.id === user?.id && canEdit) || isAdmin) && (
                    <button onClick={() => remove(c.id)} className="ml-auto text-2xs text-muted-foreground opacity-0 hover:text-danger group-hover:opacity-100">
                      Delete
                    </button>
                  )}
                </div>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-relaxed">{renderBody(c.body, members)}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No comments yet.</p>
      )}

      {canEdit && (
        <div className="relative mt-5">
          {suggestions.length > 0 && (
            <ul className="absolute bottom-full z-10 mb-1 w-56 rounded-md border bg-card p-1 shadow-pop">
              {suggestions.map((m, i) => (
                <li key={m.userId}>
                  <button
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertMention(m);
                    }}
                    className={cn('flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm', i === highlight && 'bg-muted')}
                  >
                    <Avatar user={m.user} size={18} /> {m.user.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="rounded-lg border bg-card shadow-card focus-within:border-ring/60 focus-within:ring-2 focus-within:ring-ring/20">
            <textarea
              ref={inputRef}
              value={body}
              rows={2}
              maxLength={5000}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if (suggestions.length) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHighlight((h) => (h + 1) % suggestions.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHighlight((h) => (h - 1 + suggestions.length) % suggestions.length);
                    return;
                  }
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    insertMention(suggestions[highlight]!);
                    return;
                  }
                  if (e.key === 'Escape') {
                    setMentionQuery(null);
                    return;
                  }
                }
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit();
              }}
              placeholder="Leave a comment… use @ to mention"
              className="block w-full resize-none bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-muted-foreground/70 focus-visible:ring-0 focus-visible:ring-offset-0"
            />
            <div className="flex justify-end px-2 pb-2">
              <Button size="sm" variant="primary" loading={busy} disabled={!body.trim()} onClick={submit}>
                Comment
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Activity ────────────────────────────────────────────────────────────────

const FIELD_NAMES: Record<string, string> = {
  title: 'title',
  description: 'description',
  priority: 'priority',
  assigneeId: 'assignee',
  dueDate: 'due date',
  isPublic: 'roadmap visibility',
  labels: 'labels',
};

export function describeActivity(a: Activity, members: Member[]): React.ReactNode {
  const m = (a.metadata ?? {}) as Record<string, unknown>;
  const name = (id: unknown) => members.find((x) => x.userId === id)?.user.name ?? 'someone';
  switch (a.action) {
    case 'task.created':
      return 'created the task';
    case 'task.deleted':
      return 'deleted the task';
    case 'task.status_changed': {
      const to = STATUS_META[m['to'] as keyof typeof STATUS_META]?.label ?? String(m['to']);
      const via = m['source'] === 'github' ? ` via pull request #${m['pr']}` : '';
      return (
        <>
          moved to <b className="font-medium">{to}</b>
          {via}
        </>
      );
    }
    case 'task.updated': {
      const changes = (m['changes'] ?? {}) as Record<string, { from: unknown; to: unknown }>;
      const parts = Object.entries(changes).map(([field, c]) => {
        if (field === 'priority') return `set priority to ${PRIORITY_META[c.to as keyof typeof PRIORITY_META]?.label ?? c.to}`;
        if (field === 'assigneeId') return c.to ? `assigned ${name(c.to)}` : 'removed the assignee';
        if (field === 'title') return `renamed it to “${String(c.to)}”`;
        if (field === 'labels') return `set labels to ${(c.to as string[]).join(', ') || 'none'}`;
        if (field === 'isPublic') return c.to ? 'published it on the roadmap' : 'hid it from the roadmap';
        return `changed the ${FIELD_NAMES[field] ?? field}`;
      });
      return parts.join(', ') || 'edited the task';
    }
    case 'task.github_linked':
      return `linked pull request #${m['number'] ?? ''}`;
    default:
      return a.action.replace(/^task\./, '').replace(/_/g, ' ');
  }
}

function TaskActivity({ taskId, members }: { taskId: string; members: Member[] }) {
  const { data, isLoading } = useTaskActivity(taskId);
  if (isLoading) return <Skeleton className="h-16 w-full" />;
  if (!data?.length) return <p className="text-sm text-muted-foreground">No history yet.</p>;
  return (
    <ol className="relative space-y-3 before:absolute before:bottom-2 before:left-[9px] before:top-2 before:w-px before:bg-border">
      {data.map((a) => (
        <li key={a.id} className="relative flex items-start gap-3 text-sm">
          {a.user ? (
            <Avatar user={a.user} size={20} className="ring-4 ring-background" />
          ) : (
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-background ring-4 ring-background">
              <GitPullRequest className="h-3 w-3" />
            </span>
          )}
          <p className="flex-1 text-muted-foreground">
            <span className="font-medium text-foreground">{a.user?.name ?? 'GitHub'}</span> {describeActivity(a, members)}
          </p>
          <time className="shrink-0 text-2xs text-muted-foreground" title={formatDateTime(a.createdAt)}>
            {timeAgo(a.createdAt)}
          </time>
        </li>
      ))}
    </ol>
  );
}
