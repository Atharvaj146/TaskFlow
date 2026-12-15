'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Globe } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { projectPath, useTaskCacheWriter, useWorkspace } from '@/lib/queries';
import type { Priority, Task, TaskStatus } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/atoms';
import { AssigneePicker, LabelsPicker, PriorityPicker, StatusPicker } from './pickers';

export function CreateTaskDialog({
  workspaceId,
  projectId,
  projectKey,
  roadmapEnabled,
  open,
  onOpenChange,
  initialStatus = 'TODO',
}: {
  workspaceId: string;
  projectId: string;
  projectKey: string;
  roadmapEnabled: boolean;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initialStatus?: TaskStatus;
}) {
  const { data: workspace } = useWorkspace(workspaceId);
  const write = useTaskCacheWriter(projectId);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TaskStatus>(initialStatus);
  const [priority, setPriority] = useState<Priority>('MEDIUM');
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);

  useEffect(() => {
    if (open) setStatus(initialStatus);
  }, [open, initialStatus]);

  const reset = () => {
    setTitle('');
    setDescription('');
    setLabelIds([]);
    setDueDate('');
  };

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      const { task } = await api<{ task: Task }>(`${projectPath(workspaceId, projectId)}/tasks`, {
        method: 'POST',
        body: {
          title,
          description: description || undefined,
          status,
          priority,
          assigneeId,
          labelIds,
          isPublic,
          dueDate: dueDate ? new Date(`${dueDate}T12:00:00`).toISOString() : undefined,
        },
      });
      write(task);
      toast.success(`Created ${task.key}`);
      reset();
      if (!keepOpen) onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const labels = workspace?.labels ?? [];
  const selectedLabels = labels.filter((l) => labelIds.includes(l.id));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`New task in ${projectKey}`} className="max-w-xl p-0" hideTitle>
        <form
          onSubmit={submit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit();
          }}
        >
          <div className="px-5 pt-4">
            <p className="mb-2 font-mono text-2xs text-muted-foreground">{projectKey} › New task</p>
            <input
              autoFocus
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Task title"
              className="w-full bg-transparent text-lg font-medium outline-none placeholder:text-muted-foreground/60"
            />
            <textarea
              value={description}
              maxLength={10000}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add a description…"
              rows={4}
              className="mt-2 w-full resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted-foreground/60"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 px-4 pb-3">
            <StatusPicker value={status} onChange={setStatus} />
            <PriorityPicker value={priority} onChange={setPriority} />
            <AssigneePicker value={assigneeId} members={workspace?.members ?? []} onChange={setAssigneeId} />
            <LabelsPicker workspaceId={workspaceId} value={selectedLabels} labels={labels} onChange={setLabelIds} compact />
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              aria-label="Due date"
              className="h-7 rounded-md bg-transparent px-2 text-sm text-muted-foreground outline-none hover:bg-muted"
            />
            {roadmapEnabled && (
              <button
                type="button"
                onClick={() => setIsPublic((v) => !v)}
                aria-pressed={isPublic}
                className={cn('inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-muted', isPublic ? 'text-accent' : 'text-muted-foreground')}
              >
                <Globe className="h-3.5 w-3.5" /> {isPublic ? 'On roadmap' : 'Private'}
              </button>
            )}
          </div>
          <div className="flex items-center gap-3 border-t px-5 py-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input type="checkbox" checked={keepOpen} onChange={(e) => setKeepOpen(e.target.checked)} className="accent-current" />
              Create more
            </label>
            <span className="flex-1" />
            <span className="hidden items-center gap-1 text-2xs text-muted-foreground sm:flex">
              <Kbd>Ctrl</Kbd>
              <Kbd>Enter</Kbd>
            </span>
            <Button type="submit" variant="primary" size="sm" loading={busy} disabled={!title.trim()}>
              Create task
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
