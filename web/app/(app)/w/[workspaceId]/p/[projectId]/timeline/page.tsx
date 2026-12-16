'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { History, Pause, Play, SkipForward } from 'lucide-react';
import { STATUSES, STATUS_META } from '@/lib/constants';
import { useHistory, useWorkspace } from '@/lib/queries';
import { describeEvent, prepare, replayUntil, type ReplayTask } from '@/lib/replay';
import type { UserSummary } from '@/lib/types';
import { cn, formatDateTime, timeAgo, plural } from '@/lib/utils';
import { Avatar, EmptyState, PriorityIcon, Skeleton, StatusIcon } from '@/components/ui/atoms';
import { Button } from '@/components/ui/button';

const SPEEDS = [1, 4, 16] as const;

export default function TimelinePage() {
  const { workspaceId, projectId } = useParams<{ workspaceId: string; projectId: string }>();
  const { data: history, isLoading } = useHistory(workspaceId, projectId);
  const { data: workspace } = useWorkspace(workspaceId);

  const prepared = useMemo(() => (history ? prepare(history.events) : []), [history]);
  const start = prepared[0]?.at ?? (history ? Date.parse(history.start) : 0);
  const end = history ? Math.max(Date.parse(history.end), prepared.at(-1)?.at ?? 0) : 0;

  const [cursor, setCursor] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(4);
  const at = cursor ?? end;
  const deferred = useDeferredValue(at);

  const people = useMemo(() => {
    const map = new Map<string, UserSummary>();
    workspace?.members.forEach((m) => map.set(m.userId, m.user));
    history?.users.forEach((u) => map.set(u.id, u));
    return map;
  }, [workspace, history]);

  const board = useMemo(() => replayUntil(prepared, deferred), [prepared, deferred]);
  const columns = useMemo(() => {
    const cols = Object.fromEntries(STATUSES.map((s) => [s, [] as ReplayTask[]])) as Record<string, ReplayTask[]>;
    for (const t of board.values()) cols[t.status]!.push(t);
    for (const s of STATUSES) cols[s]!.sort((a, b) => b.changedAt - a.changedAt);
    return cols;
  }, [board]);

  // Events up to the cursor, newest first, for the "what happened" list.
  const recent = useMemo(() => {
    let i = prepared.length - 1;
    while (i >= 0 && prepared[i]!.at > deferred) i--;
    return prepared.slice(Math.max(0, i - 39), i + 1).reverse();
  }, [prepared, deferred]);

  // Playback: sweep the whole history in ~20s at 1x.
  const raf = useRef<number>();
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const tick = (now: number) => {
      const step = ((end - start) / 20000) * speed * (now - last);
      last = now;
      setCursor((c) => {
        const next = (c ?? start) + step;
        if (next >= end) {
          setPlaying(false);
          return null;
        }
        return next;
      });
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current!);
  }, [playing, speed, start, end]);

  // Event density strip above the slider (60 buckets).
  const density = useMemo(() => {
    const buckets = new Array(60).fill(0) as number[];
    const span = Math.max(end - start, 1);
    for (const { at } of prepared) buckets[Math.min(59, Math.floor(((at - start) / span) * 60))]!++;
    const max = Math.max(...buckets, 1);
    return buckets.map((b) => b / max);
  }, [prepared, start, end]);

  if (isLoading || !history) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-16" />
        <Skeleton className="h-80" />
      </div>
    );
  }
  if (!prepared.length) {
    return <EmptyState icon={<History className="h-8 w-8" />} title="No history yet" description="Create and move a few tasks, then come back to replay them." />;
  }

  const live = cursor === null;
  const recentWindow = Math.max((end - start) / 80, 60_000);
  const pct = ((at - start) / Math.max(end - start, 1)) * 100;

  return (
    <div className="flex h-full flex-col">
      {/* Scrubber */}
      <div className="border-b px-4 py-4 md:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="icon"
            variant="primary"
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={() => {
              if (!playing && live) setCursor(start);
              setPlaying((p) => !p);
            }}
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </Button>
          <div className="flex rounded-md border bg-card p-0.5 shadow-card">
            {SPEEDS.map((s) => (
              <button key={s} onClick={() => setSpeed(s)} className={cn('h-6 rounded px-2 text-xs', speed === s ? 'bg-muted font-medium' : 'text-muted-foreground')}>
                {s}×
              </button>
            ))}
          </div>
          <div className="min-w-0">
            <p className="tabular text-sm font-medium">{live ? 'Now' : formatDateTime(at)}</p>
            <p className="text-2xs text-muted-foreground">{live ? 'Live board' : `${timeAgo(at)} · ${plural(board.size, 'task')} existed`}</p>
          </div>
          <span className="flex-1" />
          <Button
            size="sm"
            variant={live ? 'ghost' : 'secondary'}
            disabled={live}
            onClick={() => {
              setPlaying(false);
              setCursor(null);
            }}
          >
            <SkipForward className="h-3.5 w-3.5" /> Back to now
          </Button>
        </div>

        <div className="relative mt-4">
          <div className="flex h-6 items-end gap-px" aria-hidden>
            {density.map((d, i) => (
              <span
                key={i}
                className={cn('flex-1 rounded-t-[2px]', (i + 0.5) / 60 <= pct / 100 ? 'bg-accent/50' : 'bg-muted-foreground/20')}
                style={{ height: d ? `${Math.max(12, d * 100)}%` : '2px' }}
              />
            ))}
          </div>
          <input
            type="range"
            min={start}
            max={end}
            step={1000}
            value={at}
            aria-label="Point in time"
            onChange={(e) => {
              setPlaying(false);
              const v = Number(e.target.value);
              setCursor(v >= end - 1000 ? null : v);
            }}
            className="mt-1 w-full cursor-pointer accent-[hsl(var(--accent))]"
          />
          <div className="flex justify-between text-2xs text-muted-foreground">
            <span>{formatDateTime(start)}</span>
            <span>{plural(history.events.length, 'event')}</span>
            <span>Now</span>
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Board at the cursor */}
        <div className="flex min-w-0 flex-1 gap-3 overflow-x-auto p-4 md:px-6">
          {STATUSES.map((s) => (
            <section key={s} className="flex w-[240px] shrink-0 flex-col md:w-auto md:min-w-[200px] md:flex-1">
              <header className="flex h-8 items-center gap-2 px-1">
                <StatusIcon status={s} />
                <span className="text-sm font-medium">{STATUS_META[s].label}</span>
                <span className="tabular text-xs text-muted-foreground">{columns[s]!.length}</span>
              </header>
              <div className="scrollbar-thin flex-1 space-y-1.5 overflow-y-auto pb-4">
                {columns[s]!.map((t) => {
                  const fresh = !live && at - t.changedAt < recentWindow;
                  return (
                    <div
                      key={t.id}
                      className={cn(
                        'rounded-md border bg-card px-2.5 py-2 shadow-card transition-[box-shadow,border-color] duration-300',
                        fresh && 'border-accent/60 ring-2 ring-accent/20'
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <PriorityIcon priority={t.priority} />
                        <span className="font-mono text-2xs text-muted-foreground">{t.number ? `${history.projectKey}-${t.number}` : '—'}</span>
                        <span className="flex-1" />
                        <Avatar user={t.assigneeId ? (people.get(t.assigneeId) ?? null) : null} size={16} />
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-snug">{t.title}</p>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        {/* What happened */}
        <aside className="hidden w-72 shrink-0 flex-col border-l lg:flex">
          <p className="border-b px-4 py-2.5 text-xs font-medium text-muted-foreground">What happened</p>
          <ol className="scrollbar-thin flex-1 overflow-y-auto p-2">
            {recent.map(({ ev, at: t }) => {
              const actor = ev.actorId ? people.get(ev.actorId) : null;
              const task = board.get(ev.taskId);
              const meta = ev.metadata ?? {};
              const number = task?.number ?? (typeof meta['number'] === 'number' ? meta['number'] : null);
              const key = number ? `${history.projectKey}-${number}` : (typeof meta['key'] === 'string' ? meta['key'] : 'a task');
              return (
                <li key={ev.id}>
                  <button
                    onClick={() => {
                      setPlaying(false);
                      setCursor(t);
                    }}
                    className="flex w-full gap-2.5 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted"
                  >
                    {actor ? (
                      <Avatar user={actor} size={18} />
                    ) : (
                      <span className="mt-0.5 h-[18px] w-[18px] shrink-0 rounded-full bg-foreground/80" title="GitHub automation" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{actor?.name ?? 'GitHub'}</span>{' '}
                      <span className="text-muted-foreground">{describeEvent(ev, key)}</span>
                      <span className="block text-2xs text-muted-foreground/80">{formatDateTime(t)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </aside>
      </div>
    </div>
  );
}
