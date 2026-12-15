import type { LabelColor, Priority, Role, TaskStatus } from './types';

export const STATUSES: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];

export const STATUS_META: Record<TaskStatus, { label: string; dot: string }> = {
  TODO: { label: 'Todo', dot: 'bg-zinc-400 dark:bg-zinc-500' },
  IN_PROGRESS: { label: 'In progress', dot: 'bg-amber-500' },
  IN_REVIEW: { label: 'In review', dot: 'bg-indigo-500' },
  DONE: { label: 'Done', dot: 'bg-emerald-500' },
};

export const PRIORITIES: Priority[] = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'];

export const PRIORITY_META: Record<Priority, { label: string; bars: number; className: string }> = {
  URGENT: { label: 'Urgent', bars: 4, className: 'text-red-500' },
  HIGH: { label: 'High', bars: 3, className: 'text-orange-500' },
  MEDIUM: { label: 'Medium', bars: 2, className: 'text-muted-foreground' },
  LOW: { label: 'Low', bars: 1, className: 'text-muted-foreground' },
};

export const ROLE_LABEL: Record<Role, string> = { ADMIN: 'Admin', MEMBER: 'Member', VIEWER: 'Viewer' };
export const ROLE_HINT: Record<Role, string> = {
  ADMIN: 'Manage members, settings and everything else',
  MEMBER: 'Create and edit projects, tasks and comments',
  VIEWER: 'Read-only access',
};

export const LABEL_COLORS: LabelColor[] = ['gray', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'violet', 'pink'];

/** Dot colour for each label colour (works in both themes). */
export const LABEL_DOT: Record<LabelColor, string> = {
  gray: 'bg-zinc-400',
  red: 'bg-red-500',
  orange: 'bg-orange-500',
  amber: 'bg-amber-500',
  green: 'bg-emerald-500',
  teal: 'bg-teal-500',
  blue: 'bg-sky-500',
  indigo: 'bg-indigo-500',
  violet: 'bg-violet-500',
  pink: 'bg-pink-500',
};
