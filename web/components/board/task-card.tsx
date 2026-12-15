'use client';

import { forwardRef, memo } from 'react';
import { CalendarDays, GitMerge, GitPullRequest, MessageSquare, ThumbsUp } from 'lucide-react';
import type { Task } from '@/lib/types';
import { cn, dueState, formatDate } from '@/lib/utils';
import { Avatar, LabelPill, PriorityIcon } from '@/components/ui/atoms';

export const TaskCardBody = memo(function TaskCardBody({ task }: { task: Task }) {
  const due = dueState(task.dueDate, task.status === 'DONE');
  const pr = task.githubLinks[0];
  return (
    <>
      <div className="flex items-center gap-2">
        <PriorityIcon priority={task.priority} />
        <span className="font-mono text-2xs text-muted-foreground">{task.key}</span>
        <span className="flex-1" />
        <Avatar user={task.assignee} size={18} />
      </div>
      <p className={cn('mt-1.5 text-sm leading-snug', task.status === 'DONE' && 'text-muted-foreground')}>{task.title}</p>
      {(task.labels.length > 0 || task.dueDate || task.commentCount > 0 || pr || (task.isPublic && task.voteCount > 0)) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
          {task.labels.slice(0, 3).map((l) => (
            <LabelPill key={l.id} label={l} />
          ))}
          {task.dueDate && (
            <span
              className={cn(
                'inline-flex h-5 items-center gap-1 rounded-full border px-1.5',
                due === 'overdue' && 'border-danger/30 text-danger',
                due === 'soon' && 'border-warning/40 text-warning'
              )}
            >
              <CalendarDays className="h-3 w-3" /> {formatDate(task.dueDate)}
            </span>
          )}
          {pr && (
            <span className="inline-flex items-center gap-0.5" title={`${pr.repoFullName}#${pr.number} (${pr.state})`}>
              {pr.state === 'merged' ? <GitMerge className="h-3 w-3 text-violet-500" /> : <GitPullRequest className="h-3 w-3 text-emerald-500" />}#{pr.number}
            </span>
          )}
          {task.commentCount > 0 && (
            <span className="inline-flex items-center gap-0.5">
              <MessageSquare className="h-3 w-3" /> {task.commentCount}
            </span>
          )}
          {task.isPublic && task.voteCount > 0 && (
            <span className="inline-flex items-center gap-0.5">
              <ThumbsUp className="h-3 w-3" /> {task.voteCount}
            </span>
          )}
        </div>
      )}
    </>
  );
});

export const TaskCardShell = forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement> & { dragging?: boolean; overlay?: boolean }>(
  function TaskCardShell({ className, dragging, overlay, ...props }, ref) {
    return (
      <div
        ref={ref}
        className={cn(
          'cursor-pointer select-none rounded-md border bg-card p-2.5 shadow-card outline-none transition-[border-color,box-shadow] hover:border-foreground/20 focus-visible:ring-2 focus-visible:ring-ring/50',
          dragging && 'opacity-40',
          overlay && 'rotate-[1.5deg] cursor-grabbing shadow-pop',
          className
        )}
        {...props}
      />
    );
  }
);
