import { Priority, TaskStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';

/**
 * Event-sourced board replay.
 *
 * Every task write appends an immutable row to `activity_logs` in the same
 * transaction as the write. Folding those events in order rebuilds the exact
 * board as it looked at any past instant — no snapshots table needed.
 */

export interface ReplayEvent {
  id: string;
  taskId: string;
  action: string;
  at: Date;
  metadata: Record<string, unknown> | null;
  actorId?: string | null;
}

export interface TaskState {
  id: string;
  number: number | null;
  title: string;
  status: TaskStatus;
  priority: Priority;
  assigneeId: string | null;
  createdAt: Date;
}

const REPLAYED_ACTIONS = ['task.created', 'task.status_changed', 'task.updated', 'task.deleted'] as const;

/** Apply one event to the board state (mutates `state`). Unknown actions are ignored. */
export function applyEvent(state: Map<string, TaskState>, ev: ReplayEvent): void {
  const m = ev.metadata ?? {};
  switch (ev.action) {
    case 'task.created': {
      state.set(ev.taskId, {
        id: ev.taskId,
        number: typeof m['number'] === 'number' ? (m['number'] as number) : null,
        title: String(m['title'] ?? 'Untitled'),
        status: (m['status'] as TaskStatus) ?? TaskStatus.TODO,
        priority: (m['priority'] as Priority) ?? Priority.MEDIUM,
        assigneeId: (m['assigneeId'] as string | null) ?? null,
        createdAt: ev.at,
      });
      return;
    }
    case 'task.status_changed': {
      const t = state.get(ev.taskId);
      if (t && typeof m['to'] === 'string') t.status = m['to'] as TaskStatus;
      return;
    }
    case 'task.updated': {
      const t = state.get(ev.taskId);
      const changes = (m['changes'] ?? {}) as Record<string, { to?: unknown }>;
      if (!t) return;
      if (changes['title']?.to !== undefined) t.title = String(changes['title'].to);
      if (changes['priority']?.to !== undefined) t.priority = changes['priority'].to as Priority;
      if (changes['assigneeId'] !== undefined) t.assigneeId = (changes['assigneeId'].to as string | null) ?? null;
      return;
    }
    case 'task.deleted':
      state.delete(ev.taskId);
      return;
  }
}

/** Board state at `until` (inclusive). `events` must be sorted by time ascending. */
export function replay(events: ReplayEvent[], until: Date): Map<string, TaskState> {
  const state = new Map<string, TaskState>();
  const limit = until.getTime();
  for (const ev of events) {
    if (ev.at.getTime() > limit) break;
    applyEvent(state, ev);
  }
  return state;
}

export function countByStatus(state: Map<string, TaskState>): Record<TaskStatus, number> {
  const counts: Record<TaskStatus, number> = { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };
  for (const t of state.values()) counts[t.status]++;
  return counts;
}

/**
 * Daily end-of-day counts per status from `from` to `to` in one linear sweep
 * over the events (O(events + days)), used for the cumulative flow diagram.
 */
export function dailyFlow(events: ReplayEvent[], from: Date, to: Date) {
  const state = new Map<string, TaskState>();
  const days: Array<{ date: string } & Record<TaskStatus, number>> = [];
  let i = 0;

  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  while (cursor.getTime() <= to.getTime()) {
    const endOfDay = cursor.getTime() + 24 * 60 * 60 * 1000 - 1;
    while (i < events.length && events[i]!.at.getTime() <= endOfDay) applyEvent(state, events[i++]!);
    days.push({ date: cursor.toISOString().slice(0, 10), ...countByStatus(state) });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

/**
 * Load a project's replayable history. Tasks that predate event logging get a
 * synthetic `task.created` event from their current row, so replay is complete.
 */
export async function loadProjectEvents(projectId: string, max = 20000): Promise<{ events: ReplayEvent[]; truncated: boolean }> {
  const [rows, tasks] = await Promise.all([
    prisma.activityLog.findMany({
      where: { projectId, action: { in: [...REPLAYED_ACTIONS] } },
      select: { id: true, entityId: true, action: true, createdAt: true, metadata: true, userId: true },
      // Keep the newest events when a project is huge, so "now" is always exact.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: max + 1,
    }),
    prisma.task.findMany({
      where: { projectId },
      select: { id: true, number: true, title: true, status: true, priority: true, assigneeId: true, createdAt: true },
    }),
  ]);

  const truncated = rows.length > max;
  const events: ReplayEvent[] = (truncated ? rows.slice(0, max) : rows).reverse().map((r) => ({
    id: r.id,
    taskId: r.entityId,
    action: r.action,
    at: r.createdAt,
    metadata: (r.metadata as Record<string, unknown> | null) ?? null,
    actorId: r.userId,
  }));

  // Fill in task numbers for events recorded before numbers existed, and add
  // synthetic creation events for tasks with no history.
  const numberById = new Map(tasks.map((t) => [t.id, t.number]));
  const created = new Set<string>();
  for (const ev of events) {
    if (ev.action === 'task.created') {
      created.add(ev.taskId);
      if (ev.metadata && ev.metadata['number'] === undefined && numberById.has(ev.taskId)) {
        ev.metadata = { ...ev.metadata, number: numberById.get(ev.taskId) };
      }
    }
  }
  const synthetic: ReplayEvent[] = tasks
    .filter((t) => !created.has(t.id))
    .map((t) => ({
      id: `synthetic-${t.id}`,
      taskId: t.id,
      action: 'task.created',
      at: t.createdAt,
      actorId: null,
      metadata: { title: t.title, status: t.status, priority: t.priority, assigneeId: t.assigneeId, number: t.number },
    }));

  const all = synthetic.length ? [...events, ...synthetic].sort((a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id)) : events;
  return { events: all, truncated };
}
