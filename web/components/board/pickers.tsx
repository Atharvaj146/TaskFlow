'use client';

import { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import { CalendarDays, Check, Plus, Tag, X } from 'lucide-react';
import { toast } from 'sonner';
import { LABEL_COLORS, PRIORITIES, PRIORITY_META, STATUSES, STATUS_META } from '@/lib/constants';
import { errorMessage } from '@/lib/api';
import { useCreateLabel } from '@/lib/queries';
import type { Label, Member, Priority, TaskStatus } from '@/lib/types';
import { cn, dueState, formatDate, fromDateInput, toDateInput } from '@/lib/utils';
import { Avatar, LabelPill, PriorityIcon, StatusIcon } from '@/components/ui/atoms';
import { Menu, MenuContent, MenuItem, MenuTrigger, Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';

const trigger =
  'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-sm text-foreground hover:bg-muted disabled:pointer-events-none data-[state=open]:bg-muted';

export function StatusPicker({ value, onChange, disabled }: { value: TaskStatus; onChange: (s: TaskStatus) => void; disabled?: boolean }) {
  return (
    <Menu>
      <MenuTrigger className={trigger} disabled={disabled}>
        <StatusIcon status={value} />
        {STATUS_META[value].label}
      </MenuTrigger>
      <MenuContent>
        {STATUSES.map((s) => (
          <MenuItem key={s} checked={s === value} onSelect={() => s !== value && onChange(s)}>
            <StatusIcon status={s} /> {STATUS_META[s].label}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

export function PriorityPicker({ value, onChange, disabled }: { value: Priority; onChange: (p: Priority) => void; disabled?: boolean }) {
  return (
    <Menu>
      <MenuTrigger className={trigger} disabled={disabled}>
        <PriorityIcon priority={value} />
        {PRIORITY_META[value].label}
      </MenuTrigger>
      <MenuContent>
        {PRIORITIES.map((p) => (
          <MenuItem key={p} checked={p === value} onSelect={() => p !== value && onChange(p)}>
            <PriorityIcon priority={p} /> {PRIORITY_META[p].label}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

const listItem = 'flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm aria-selected:bg-muted';

export function AssigneePicker({
  value,
  members,
  onChange,
  disabled,
}: {
  value: string | null;
  members: Member[];
  onChange: (id: string | null) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const current = members.find((m) => m.userId === value)?.user ?? null;
  const pick = (id: string | null) => {
    setOpen(false);
    if (id !== value) onChange(id);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={trigger} disabled={disabled}>
        <Avatar user={current} size={18} />
        <span className={cn(!current && 'text-muted-foreground')}>{current?.name ?? 'Unassigned'}</span>
      </PopoverTrigger>
      <PopoverContent className="w-60">
        <Command loop>
          <Command.Input autoFocus placeholder="Assign to…" className="h-9 w-full border-b bg-transparent px-3 text-sm outline-none" />
          <Command.List className="max-h-64 overflow-y-auto p-1">
            <Command.Empty className="py-6 text-center text-sm text-muted-foreground">No people found.</Command.Empty>
            <Command.Item value="unassigned" className={listItem} onSelect={() => pick(null)}>
              <Avatar user={null} size={18} /> Unassigned
              {!value && <Check className="ml-auto h-3.5 w-3.5" />}
            </Command.Item>
            {members.map((m) => (
              <Command.Item key={m.userId} value={`${m.user.name} ${m.user.email}`} className={listItem} onSelect={() => pick(m.userId)}>
                <Avatar user={m.user} size={18} /> <span className="truncate">{m.user.name}</span>
                {value === m.userId && <Check className="ml-auto h-3.5 w-3.5" />}
              </Command.Item>
            ))}
          </Command.List>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

const MAX_LABELS = 10;

export function LabelsPicker({
  workspaceId,
  value,
  labels,
  onChange,
  disabled,
  compact,
}: {
  workspaceId: string;
  value: Label[];
  labels: Label[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [search, setSearch] = useState('');
  const createLabel = useCreateLabel(workspaceId);
  // Quick successive clicks must build on each other, not on the not-yet-saved `value`.
  const [pending, setPending] = useState<string[] | null>(null);
  const valueKey = value.map((l) => l.id).sort().join(',');
  useEffect(() => {
    setPending((p) => (p && [...p].sort().join(',') === valueKey ? null : p));
  }, [valueKey]);
  const selected = new Set(pending ?? value.map((l) => l.id));
  const commit = (ids: string[]) => {
    if (ids.length > MAX_LABELS) {
      toast.error(`A task can have at most ${MAX_LABELS} labels`);
      return;
    }
    setPending(ids);
    onChange(ids);
  };
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    commit([...next]);
  };
  const exact = labels.some((l) => l.name.toLowerCase() === search.trim().toLowerCase());

  return (
    <Popover
      onOpenChange={() => {
        setSearch('');
        setPending(null);
      }}
    >
      <PopoverTrigger className={cn(trigger, 'h-auto min-h-7 flex-wrap py-1')} disabled={disabled}>
        {value.length ? (
          value.map((l) => <LabelPill key={l.id} label={l} />)
        ) : (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Tag className="h-3.5 w-3.5" /> {compact ? 'Labels' : 'Add labels'}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-60">
        <Command loop>
          <Command.Input
            autoFocus
            value={search}
            onValueChange={setSearch}
            placeholder="Find or create a label…"
            className="h-9 w-full border-b bg-transparent px-3 text-sm outline-none"
          />
          <Command.List className="max-h-64 overflow-y-auto p-1">
            {labels.map((l) => (
              <Command.Item key={l.id} value={l.name} className={listItem} onSelect={() => toggle(l.id)}>
                <span className={cn('flex h-3.5 w-3.5 items-center justify-center rounded-sm border', selected.has(l.id) && 'border-foreground bg-foreground text-background')}>
                  {selected.has(l.id) && <Check className="h-2.5 w-2.5" />}
                </span>
                <LabelPill label={l} className="border-0 px-0" />
              </Command.Item>
            ))}
            {search.trim() && !exact && (
              <Command.Item
                value={`create ${search}`}
                className={listItem}
                onSelect={async () => {
                  try {
                    const color = LABEL_COLORS[(labels.length + 1) % LABEL_COLORS.length]!;
                    const label = await createLabel.mutateAsync({ name: search.trim(), color });
                    commit([...selected, label.id]);
                    setSearch('');
                  } catch (err) {
                    toast.error(errorMessage(err));
                  }
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Create “{search.trim()}”
              </Command.Item>
            )}
            {!labels.length && !search && <p className="px-2 py-4 text-center text-xs text-muted-foreground">Type to create your first label.</p>}
          </Command.List>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Due date as a styled label over an invisible native date input: the browser's
 * own picker, without its "dd-mm-yyyy" text box. `value` is an ISO string.
 */
export function DueDatePicker({
  value,
  onChange,
  disabled,
  done = false,
  placeholder = 'No due date',
}: {
  value: string | null;
  onChange: (iso: string | null) => void;
  disabled?: boolean;
  done?: boolean;
  placeholder?: string;
}) {
  return (
    <div className="flex items-center gap-0.5">
      <label
        className={cn(
          'relative flex h-7 items-center gap-1.5 rounded-md px-2 text-sm focus-within:ring-2 focus-within:ring-ring/60',
          !disabled && 'cursor-pointer hover:bg-muted',
          !value ? 'text-muted-foreground' : dueState(value, done) === 'overdue' && 'text-danger'
        )}
      >
        <CalendarDays className="h-3.5 w-3.5" />
        {value ? formatDate(value) : placeholder}
        <input
          type="date"
          aria-label="Due date"
          disabled={disabled}
          value={toDateInput(value)}
          onClick={(e) => e.currentTarget.showPicker?.()}
          onChange={(e) => onChange(fromDateInput(e.target.value))}
          className="absolute inset-0 cursor-pointer opacity-0 focus-visible:ring-0 disabled:cursor-default"
        />
      </label>
      {value && !disabled && (
        <button
          type="button"
          aria-label="Clear due date"
          onClick={() => onChange(null)}
          className="flex h-6 w-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
