import { Priority, TaskStatus } from '@/types';

export interface KanbanColumnMeta {
  status: TaskStatus;
  label: string;
  dotColor: string;
  accentBorder: string;
}

export const KANBAN_COLUMNS: KanbanColumnMeta[] = [
  {
    status: 'TODO',
    label: 'To Do',
    dotColor: 'bg-slate-400',
    accentBorder: 'border-t-slate-400',
  },
  {
    status: 'IN_PROGRESS',
    label: 'In Progress',
    dotColor: 'bg-blue-500',
    accentBorder: 'border-t-blue-500',
  },
  {
    status: 'IN_REVIEW',
    label: 'In Review',
    dotColor: 'bg-amber-500',
    accentBorder: 'border-t-amber-500',
  },
  {
    status: 'DONE',
    label: 'Done',
    dotColor: 'bg-emerald-500',
    accentBorder: 'border-t-emerald-500',
  },
];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  TODO: 'To Do',
  IN_PROGRESS: 'In Progress',
  IN_REVIEW: 'In Review',
  DONE: 'Done',
};

export const PRIORITY_CONFIG: Record<
  Priority,
  { label: string; badgeClass: string }
> = {
  LOW: {
    label: 'Low',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  MEDIUM: {
    label: 'Medium',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  HIGH: {
    label: 'High',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  URGENT: {
    label: 'Urgent',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  },
};
