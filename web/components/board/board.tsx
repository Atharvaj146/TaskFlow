'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/api';
import { STATUSES, STATUS_META } from '@/lib/constants';
import { useMoveTask } from '@/lib/queries';
import type { Task, TaskStatus } from '@/lib/types';
import { cn } from '@/lib/utils';
import { StatusIcon } from '@/components/ui/atoms';
import { TaskCardBody, TaskCardShell } from './task-card';

type Columns = Record<TaskStatus, string[]>;

/** Open columns follow the persisted order; Done shows most recently finished first. */
export function sortColumn(status: TaskStatus, tasks: Task[]) {
  return status === 'DONE'
    ? [...tasks].sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    : [...tasks].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

function toColumns(tasks: Task[]): Columns {
  const cols = Object.fromEntries(STATUSES.map((s) => [s, [] as Task[]])) as Record<TaskStatus, Task[]>;
  for (const t of tasks) cols[t.status].push(t);
  return Object.fromEntries(STATUSES.map((s) => [s, sortColumn(s, cols[s]).map((t) => t.id)])) as Columns;
}

function SortableCard({ task, disabled, onOpen }: { task: Task; disabled: boolean; onOpen: (id: string) => void }) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: task.id, disabled });
  const { onKeyDown: dragKeyDown, ...dragListeners } = (listeners ?? {}) as Record<string, (e: React.SyntheticEvent) => void>;
  return (
    <TaskCardShell
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      dragging={isDragging}
      {...attributes}
      {...dragListeners}
      onClick={() => onOpen(task.id)}
      onKeyDown={(e) => {
        // Enter opens the task; Space picks it up for keyboard dragging.
        if (e.key === 'Enter') onOpen(task.id);
        else dragKeyDown?.(e);
      }}
      role="button"
      aria-label={`${task.key} ${task.title}`}
    >
      <TaskCardBody task={task} />
    </TaskCardShell>
  );
}

function Column({
  status,
  ids,
  byId,
  total,
  canEdit,
  onOpen,
  onAdd,
}: {
  status: TaskStatus;
  ids: string[];
  byId: Map<string, Task>;
  total: number;
  canEdit: boolean;
  onOpen: (id: string) => void;
  onAdd: (status: TaskStatus) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section className="flex w-[300px] shrink-0 flex-col md:w-auto md:min-w-[220px] md:flex-1">
      <header className="flex h-9 items-center gap-2 px-1">
        <StatusIcon status={status} />
        <h2 className="text-sm font-medium">{STATUS_META[status].label}</h2>
        <span className="tabular text-xs text-muted-foreground">{total}</span>
        <span className="flex-1" />
        {canEdit && status !== 'DONE' && (
          <button
            onClick={() => onAdd(status)}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={`Add task to ${STATUS_META[status].label}`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </header>
      <SortableContext id={status} items={ids} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className={cn(
            'scrollbar-thin flex min-h-[120px] flex-1 flex-col gap-1.5 overflow-y-auto rounded-lg p-1 pb-6 transition-colors',
            isOver && 'bg-muted/60'
          )}
        >
          {ids.map((id) => {
            const task = byId.get(id);
            return task ? <SortableCard key={id} task={task} disabled={!canEdit} onOpen={onOpen} /> : null;
          })}
          {ids.length === 0 && (
            <div className="flex h-20 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">
              {canEdit ? 'Drop tasks here' : 'Nothing here'}
            </div>
          )}
          {status === 'DONE' && total > ids.length && (
            <p className="px-1 pt-1 text-center text-2xs text-muted-foreground">Showing the {ids.length} most recent of {total}</p>
          )}
        </div>
      </SortableContext>
    </section>
  );
}

export function BoardView({
  workspaceId,
  projectId,
  tasks,
  counts,
  filtered,
  canEdit,
  onOpen,
  onAdd,
}: {
  workspaceId: string;
  projectId: string;
  tasks: Task[];
  counts: Record<TaskStatus, number>;
  filtered: boolean;
  canEdit: boolean;
  onOpen: (id: string) => void;
  onAdd: (status: TaskStatus) => void;
}) {
  const move = useMoveTask(workspaceId, projectId);
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const [columns, setColumns] = useState<Columns>(() => toColumns(tasks));
  const [activeId, setActiveId] = useState<string | null>(null);
  const origin = useRef<TaskStatus | null>(null);

  // Follow server/socket updates, except mid-drag.
  useEffect(() => {
    if (!activeId) setColumns(toColumns(tasks));
  }, [tasks, activeId]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const findColumn = (id: string): TaskStatus | null =>
    (STATUSES as string[]).includes(id) ? (id as TaskStatus) : (STATUSES.find((s) => columns[s].includes(id)) ?? null);

  const onDragStart = ({ active }: DragStartEvent) => {
    setActiveId(String(active.id));
    origin.current = findColumn(String(active.id));
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    const from = findColumn(String(active.id));
    const to = findColumn(String(over.id));
    if (!from || !to || from === to) return;
    setColumns((cols) => {
      const target = cols[to].filter((id) => id !== active.id);
      // Done is ordered by completion time, so a newly finished task always lands on top.
      const overIndex = to === 'DONE' ? 0 : target.indexOf(String(over.id));
      const index = overIndex >= 0 ? overIndex : target.length;
      target.splice(index, 0, String(active.id));
      return { ...cols, [from]: cols[from].filter((id) => id !== active.id), [to]: target };
    });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const id = String(active.id);
    setActiveId(null);
    const task = byId.get(id);
    const to = over ? findColumn(String(over.id)) : null;
    if (!task || !to || !over) {
      setColumns(toColumns(tasks));
      return;
    }

    let ids = columns[to];
    if (to !== 'DONE' && over.id !== id && ids.includes(String(over.id))) {
      ids = arrayMove(ids, ids.indexOf(id), ids.indexOf(String(over.id)));
      setColumns((c) => ({ ...c, [to]: ids }));
    }
    const index = ids.indexOf(id);
    const afterId = to === 'DONE' ? null : (ids[index - 1] ?? null);
    const beforeId = to === 'DONE' ? (ids[1] ?? null) : (ids[index + 1] ?? null);

    const original = toColumns(tasks)[origin.current ?? task.status];
    const oldIndex = original.indexOf(id);
    const unchanged = to === task.status && (to === 'DONE' || (original[oldIndex - 1] ?? null) === afterId);
    if (unchanged) return;

    const above = afterId ? byId.get(afterId)?.position : undefined;
    const below = beforeId ? byId.get(beforeId)?.position : undefined;
    const position =
      above !== undefined && below !== undefined ? (above + below) / 2 : above !== undefined ? above + 1024 : below !== undefined ? below - 1024 : 0;

    move.mutate(
      { task, status: to, afterId, beforeId, position },
      { onError: (err) => toast.error(errorMessage(err, 'Could not move the task')) }
    );
  };

  const active = activeId ? byId.get(activeId) : null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null);
        setColumns(toColumns(tasks));
      }}
    >
      <div className="flex h-full gap-3 overflow-x-auto px-4 pb-2 pt-1 md:px-6">
        {STATUSES.map((s) => (
          <Column
            key={s}
            status={s}
            ids={columns[s]}
            byId={byId}
            total={filtered ? columns[s].length : counts[s]}
            canEdit={canEdit}
            onOpen={onOpen}
            onAdd={onAdd}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={{ duration: 160, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }}>
        {active ? (
          <TaskCardShell overlay className="w-[280px]">
            <TaskCardBody task={active} />
          </TaskCardShell>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
