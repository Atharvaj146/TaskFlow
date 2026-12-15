'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/components/providers/auth';
import { useWorkspace } from './queries';
import type { Role } from './types';

export function useMyRole(workspaceId: string | undefined): { role: Role | null; canEdit: boolean; isAdmin: boolean; isOwner: boolean } {
  const { user } = useAuth();
  const { data } = useWorkspace(workspaceId);
  const role = data?.members.find((m) => m.userId === user?.id)?.role ?? null;
  return {
    role,
    canEdit: role === 'ADMIN' || role === 'MEMBER',
    isAdmin: role === 'ADMIN',
    isOwner: Boolean(data && user && data.ownerId === user.id),
  };
}

/** Global keyboard shortcut that ignores keystrokes while typing in a field. */
export function useHotkey(key: string, handler: (e: KeyboardEvent) => void, opts: { meta?: boolean; enabled?: boolean } = {}) {
  const { meta = false, enabled = true } = opts;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== key.toLowerCase()) return;
      if (meta !== (e.metaKey || e.ctrlKey)) return;
      const el = e.target as HTMLElement | null;
      if (!meta && el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      if (!meta && (e.metaKey || e.ctrlKey || e.altKey)) return;
      e.preventDefault();
      handler(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key, handler, meta, enabled]);
}

export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** App-wide intents (open "new task", etc.) without prop drilling. */
export const intents = {
  newTask: () => window.dispatchEvent(new CustomEvent('tf:new-task')),
  onNewTask: (fn: () => void) => {
    window.addEventListener('tf:new-task', fn);
    return () => window.removeEventListener('tf:new-task', fn);
  },
};

export const LAST_WORKSPACE_KEY = 'tf:last-workspace';

/** True once `busy` has lasted longer than `ms` — used to explain free-tier cold starts. */
export function useSlow(busy: boolean, ms = 4000) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return;
    }
    const t = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(t);
  }, [busy, ms]);
  return slow;
}
