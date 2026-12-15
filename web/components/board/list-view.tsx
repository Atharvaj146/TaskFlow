'use client';

import { STATUSES, STATUS_META } from '@/lib/constants';
import type { Task, TaskStatus } from '@/lib/types';
import { cn, dueState, formatDate } from '@/lib/utils';
import { Avatar, LabelPill, PriorityIcon, StatusIcon } from '@/components/ui/atoms';
import { sortColumn } from './board';

export function ListView({ tasks, counts, filtered, onOpen }: { tasks: Task[]; counts: Record<TaskStatus, number>; filtered: boolean; onOpen: (id: string) => void }) {
  return (
    <div className="scrollbar-thin h-full overflow-y-auto pb-10">
      {STATUSES.map((status) => {
        const rows = sortColumn(
          status,
          tasks.filter((t) => t.status === status)
        );
        if (!rows.length) return null;
        return (
          <section key={status}>
            <header className="sticky top-0 z-10 flex h-9 items-center gap-2 border-y bg-subtle px-4 md:px-6">
              <StatusIcon status={status} />
              <span className="text-sm font-medium">{STATUS_META[status].label}</span>
              <span className="tabular text-xs text-muted-foreground">{filtered ? rows.length : counts[status]}</span>
            </header>
            <ul>
              {rows.map((t) => {
                const due = dueState(t.dueDate, t.status === 'DONE');
                return (
                  <li key={t.id}>
                    <button
                      onClick={() => onOpen(t.id)}
                      className="flex h-10 w-full items-center gap-3 border-b px-4 text-left text-sm hover:bg-muted/50 md:px-6"
                    >
                      <PriorityIcon priority={t.priority} />
                      <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{t.key}</span>
                      <StatusIcon status={t.status} />
                      <span className={cn('min-w-0 flex-1 truncate', t.status === 'DONE' && 'text-muted-foreground')}>{t.title}</span>
                      <span className="hidden items-center gap-1 lg:flex">
                        {t.labels.slice(0, 2).map((l) => (
                          <LabelPill key={l.id} label={l} />
                        ))}
                      </span>
                      {t.dueDate && (
                        <span className={cn('hidden w-14 text-right text-xs text-muted-foreground sm:block', due === 'overdue' && 'text-danger')}>
                          {formatDate(t.dueDate)}
                        </span>
                      )}
                      <Avatar user={t.assignee} size={20} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
