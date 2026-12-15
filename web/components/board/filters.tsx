'use client';

import { Columns3, List, Search, X } from 'lucide-react';
import { PRIORITIES, PRIORITY_META } from '@/lib/constants';
import type { Label, Member, Priority, Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Avatar, LabelPill, PriorityIcon } from '@/components/ui/atoms';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@/components/ui/menu';

export interface Filters {
  q: string;
  assignee: string | null; // user id, 'none', or 'me'
  priority: Priority | null;
  label: string | null;
}

export const EMPTY_FILTERS: Filters = { q: '', assignee: null, priority: null, label: null };

export const isFiltered = (f: Filters) => Boolean(f.q.trim() || f.assignee || f.priority || f.label);

export function applyFilters(tasks: Task[], f: Filters, me: string | undefined) {
  const q = f.q.trim().toLowerCase();
  return tasks.filter((t) => {
    if (q && !t.title.toLowerCase().includes(q) && !t.key.toLowerCase().includes(q)) return false;
    if (f.priority && t.priority !== f.priority) return false;
    if (f.label && !t.labels.some((l) => l.id === f.label)) return false;
    if (f.assignee === 'none' && t.assigneeId) return false;
    if (f.assignee === 'me' && t.assigneeId !== me) return false;
    if (f.assignee && !['none', 'me'].includes(f.assignee) && t.assigneeId !== f.assignee) return false;
    return true;
  });
}

const chip =
  'inline-flex h-7 items-center gap-1.5 rounded-md border border-dashed px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted';
const activeChip = 'border-solid border-border bg-card text-foreground shadow-card';

export function FilterBar({
  filters,
  onChange,
  members,
  labels,
  view,
  onView,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  members: Member[];
  labels: Label[];
  view: 'board' | 'list';
  onView: (v: 'board' | 'list') => void;
}) {
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const assignee = members.find((m) => m.userId === filters.assignee)?.user;
  const label = labels.find((l) => l.id === filters.label);

  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 md:px-6">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          value={filters.q}
          onChange={(e) => set({ q: e.target.value })}
          placeholder="Filter tasks…"
          className="h-7 w-44 rounded-md border bg-card pl-7 pr-2 text-xs shadow-card outline-none placeholder:text-muted-foreground focus:border-ring/60 focus:ring-2 focus:ring-ring/20"
        />
      </div>

      <Menu>
        <MenuTrigger className={cn(chip, filters.assignee && activeChip)}>
          {filters.assignee === 'me' ? 'Assigned to me' : filters.assignee === 'none' ? 'Unassigned' : assignee ? (
            <>
              <Avatar user={assignee} size={14} /> {assignee.name}
            </>
          ) : (
            'Assignee'
          )}
        </MenuTrigger>
        <MenuContent>
          <MenuItem checked={filters.assignee === 'me'} onSelect={() => set({ assignee: 'me' })}>
            Assigned to me
          </MenuItem>
          <MenuItem checked={filters.assignee === 'none'} onSelect={() => set({ assignee: 'none' })}>
            Unassigned
          </MenuItem>
          <MenuSeparator />
          {members.map((m) => (
            <MenuItem key={m.userId} checked={filters.assignee === m.userId} onSelect={() => set({ assignee: m.userId })}>
              <Avatar user={m.user} size={16} /> {m.user.name}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>

      <Menu>
        <MenuTrigger className={cn(chip, filters.priority && activeChip)}>
          {filters.priority ? (
            <>
              <PriorityIcon priority={filters.priority} /> {PRIORITY_META[filters.priority].label}
            </>
          ) : (
            'Priority'
          )}
        </MenuTrigger>
        <MenuContent>
          {PRIORITIES.map((p) => (
            <MenuItem key={p} checked={filters.priority === p} onSelect={() => set({ priority: p })}>
              <PriorityIcon priority={p} /> {PRIORITY_META[p].label}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>

      {labels.length > 0 && (
        <Menu>
          <MenuTrigger className={cn(chip, filters.label && activeChip)}>{label ? <LabelPill label={label} className="border-0 px-0" /> : 'Label'}</MenuTrigger>
          <MenuContent>
            <MenuLabel>Labels</MenuLabel>
            {labels.map((l) => (
              <MenuItem key={l.id} checked={filters.label === l.id} onSelect={() => set({ label: l.id })}>
                <LabelPill label={l} className="border-0 px-0" />
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      )}

      {isFiltered(filters) && (
        <button onClick={() => onChange(EMPTY_FILTERS)} className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="h-3.5 w-3.5" /> Clear
        </button>
      )}

      <div className="ml-auto flex rounded-md border bg-card p-0.5 shadow-card">
        {(
          [
            ['board', Columns3, 'Board'],
            ['list', List, 'List'],
          ] as const
        ).map(([v, Icon, text]) => (
          <button
            key={v}
            onClick={() => onView(v)}
            aria-pressed={view === v}
            className={cn('inline-flex h-6 items-center gap-1.5 rounded px-2 text-xs', view === v ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}
          >
            <Icon className="h-3.5 w-3.5" /> {text}
          </button>
        ))}
      </div>
    </div>
  );
}
