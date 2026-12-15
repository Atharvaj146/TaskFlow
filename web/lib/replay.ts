import type { HistoryEvent, Priority, TaskStatus } from './types';

/**
 * Client copy of the server's event replay (api/src/services/timeline.service.ts).
 * Running it in the browser makes scrubbing the timeline instant: one fetch of
 * the event log, then every frame is a pure fold over the events.
 */
export interface ReplayTask {
  id: string;
  number: number | null;
  title: string;
  status: TaskStatus;
  priority: Priority;
  assigneeId: string | null;
  createdAt: number;
  changedAt: number;
}

export function applyEvent(state: Map<string, ReplayTask>, ev: HistoryEvent, at: number) {
  const m = ev.metadata ?? {};
  switch (ev.action) {
    case 'task.created':
      state.set(ev.taskId, {
        id: ev.taskId,
        number: typeof m['number'] === 'number' ? (m['number'] as number) : null,
        title: String(m['title'] ?? 'Untitled'),
        status: (m['status'] as TaskStatus) ?? 'TODO',
        priority: (m['priority'] as Priority) ?? 'MEDIUM',
        assigneeId: (m['assigneeId'] as string | null) ?? null,
        createdAt: at,
        changedAt: at,
      });
      return;
    case 'task.status_changed': {
      const t = state.get(ev.taskId);
      if (t && typeof m['to'] === 'string') state.set(ev.taskId, { ...t, status: m['to'] as TaskStatus, changedAt: at });
      return;
    }
    case 'task.updated': {
      const t = state.get(ev.taskId);
      if (!t) return;
      const c = (m['changes'] ?? {}) as Record<string, { to?: unknown }>;
      state.set(ev.taskId, {
        ...t,
        title: c['title']?.to !== undefined ? String(c['title'].to) : t.title,
        priority: c['priority']?.to !== undefined ? (c['priority'].to as Priority) : t.priority,
        assigneeId: c['assigneeId'] !== undefined ? ((c['assigneeId'].to as string | null) ?? null) : t.assigneeId,
        changedAt: at,
      });
      return;
    }
    case 'task.deleted':
      state.delete(ev.taskId);
  }
}

/** Pre-parse timestamps once so scrubbing never re-parses dates. */
export function prepare(events: HistoryEvent[]) {
  return events.map((e) => ({ ev: e, at: Date.parse(e.at) }));
}

export function replayUntil(prepared: Array<{ ev: HistoryEvent; at: number }>, until: number) {
  const state = new Map<string, ReplayTask>();
  for (const { ev, at } of prepared) {
    if (at > until) break;
    applyEvent(state, ev, at);
  }
  return state;
}

/** Human sentence for a single event, used in the timeline's event list. */
export function describeEvent(ev: HistoryEvent, key: string): string {
  const m = ev.metadata ?? {};
  switch (ev.action) {
    case 'task.created':
      return `created ${key}`;
    case 'task.deleted':
      return `deleted ${key}`;
    case 'task.status_changed':
      return `moved ${key} to ${statusLabel(m['to'] as string)}`;
    case 'task.updated': {
      const fields = Object.keys((m['changes'] ?? {}) as object);
      return `edited ${fields.join(', ') || 'details'} of ${key}`;
    }
    default:
      return `${ev.action.replace('task.', '')} ${key}`;
  }
}

const statusLabel = (s: string) =>
  ({ TODO: 'Todo', IN_PROGRESS: 'In progress', IN_REVIEW: 'In review', DONE: 'Done' })[s] ?? s;
