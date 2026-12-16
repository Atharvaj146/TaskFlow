'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { STATUS_META } from '@/lib/constants';
import { useInsights } from '@/lib/queries';
import type { Insights, TaskStatus } from '@/lib/types';
import { cn, formatDay, hours, plural } from '@/lib/utils';
import { ChartCard, FlowChart, Legend, SERIES, Swatch, ThroughputChart } from '@/components/project/charts';
import { Avatar, Skeleton } from '@/components/ui/atoms';

const RANGES = [14, 30, 90] as const;

function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'danger' }) {
  return (
    <div className="rounded-lg border bg-card p-4 shadow-card">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn('tabular mt-1.5 text-2xl font-semibold tracking-tight', tone === 'danger' && 'text-danger')}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** date_trunc('week') skips empty weeks; fill them so the bars read as a time series. */
function fillWeeks(data: Insights['throughput'], from: string, to: string) {
  const byWeek = new Map(data.map((d) => [d.week, d.done]));
  const start = new Date(from);
  const monday = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() - ((start.getUTCDay() + 6) % 7)));
  const out: Insights['throughput'] = [];
  for (const d = monday; d <= new Date(to); d.setUTCDate(d.getUTCDate() + 7)) {
    const week = d.toISOString().slice(0, 10);
    out.push({ week, done: byWeek.get(week) ?? 0 });
  }
  return out;
}

export default function InsightsPage() {
  const { workspaceId, projectId } = useParams<{ workspaceId: string; projectId: string }>();
  const [days, setDays] = useState<number>(30);
  const { data, isLoading, isFetching } = useInsights(workspaceId, projectId, days);

  const throughput = useMemo(() => (data ? fillWeeks(data.throughput, data.range.from, data.range.to) : []), [data]);
  const statusRows = useMemo(() => {
    if (!data) return [];
    const rows = (['TODO', 'IN_PROGRESS', 'IN_REVIEW'] as const).map((s) => ({ status: s as TaskStatus, ...data.timeInStatus[s] }));
    const max = Math.max(...rows.map((r) => r.avgHours ?? 0), 1);
    const slowest = rows.filter((r) => r.status !== 'TODO').sort((a, b) => (b.avgHours ?? 0) - (a.avgHours ?? 0))[0];
    return rows.map((r) => ({ ...r, pct: ((r.avgHours ?? 0) / max) * 100, bottleneck: r === slowest && (r.avgHours ?? 0) > 0 }));
  }, [data]);
  const maxLoad = Math.max(...(data?.workload.map((w) => w.open) ?? [1]), 1);

  return (
    <div className="scrollbar-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 py-6 md:px-6">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <div>
            <h2 className="text-base font-semibold">Flow insights</h2>
            <p className="text-xs text-muted-foreground">Computed from the project&apos;s event log. Updates as work moves.</p>
          </div>
          <div className="ml-auto flex rounded-md border bg-card p-0.5 shadow-card">
            {RANGES.map((r) => (
              <button
                key={r}
                onClick={() => setDays(r)}
                aria-pressed={days === r}
                className={cn('h-6 rounded px-2.5 text-xs', days === r ? 'bg-muted font-medium' : 'text-muted-foreground hover:text-foreground')}
              >
                {r}d
              </button>
            ))}
          </div>
        </div>

        {isLoading || !data ? (
          <div className="grid gap-3 sm:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24" />
            ))}
            <Skeleton className="h-64 sm:col-span-4" />
          </div>
        ) : (
          <div className={cn('space-y-3 transition-opacity', isFetching && 'opacity-70')}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label={`Completed · ${days}d`} value={data.summary.completed} hint={`${data.summary.created} created`} />
              <Stat
                label="Cycle time (median)"
                value={hours(data.cycleTime.p50Hours)}
                hint={data.cycleTime.samples ? `85% within ${hours(data.cycleTime.p85Hours)} · ${plural(data.cycleTime.samples, 'task')}` : 'Start → done; no samples yet'}
              />
              <Stat
                label="Lead time (median)"
                value={hours(data.leadTime.p50Hours)}
                hint={data.leadTime.samples ? `85% within ${hours(data.leadTime.p85Hours)}` : 'Created → done; no samples yet'}
              />
              <Stat
                label="Open · overdue"
                value={
                  <>
                    {data.summary.open}
                    <span className="text-muted-foreground"> · </span>
                    <span className={cn(data.summary.overdue > 0 && 'text-danger')}>{data.summary.overdue}</span>
                  </>
                }
                hint={data.summary.overdue > 0 ? 'Past their due date' : 'Nothing overdue'}
              />
            </div>

            <ChartCard
              title="Cumulative flow"
              subtitle="Tasks in each column at the end of every day. A widening band is work piling up."
              legend={<Legend items={['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']} />}
              table={
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-card text-left text-muted-foreground">
                    <tr>
                      <th className="py-1 font-medium">Day</th>
                      {(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'] as const).map((s) => (
                        <th key={s} className="py-1 text-right font-medium">
                          {STATUS_META[s].label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="tabular">
                    {[...data.flow].reverse().map((d) => (
                      <tr key={d.date} className="border-t">
                        <td className="py-1">{formatDay(d.date)}</td>
                        <td className="text-right">{d.TODO}</td>
                        <td className="text-right">{d.IN_PROGRESS}</td>
                        <td className="text-right">{d.IN_REVIEW}</td>
                        <td className="text-right">{d.DONE}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              }
            >
              <FlowChart flow={data.flow} />
            </ChartCard>

            <div className="grid gap-3 lg:grid-cols-2">
              <ChartCard
                title="Weekly throughput"
                subtitle="Tasks finished per week"
                table={
                  <table className="w-full text-xs">
                    <tbody className="tabular">
                      {throughput.map((w) => (
                        <tr key={w.week} className="border-t first:border-0">
                          <td className="py-1">Week of {formatDay(w.week)}</td>
                          <td className="text-right">{w.done}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
              >
                <ThroughputChart data={throughput} />
              </ChartCard>

              <ChartCard title="Average time in each column" subtitle="Where tasks wait the longest">
                <ul className="space-y-4 pt-2">
                  {statusRows.map((r) => (
                    <li key={r.status}>
                      <div className="mb-1.5 flex items-center gap-2 text-sm">
                        <Swatch status={r.status} />
                        <span>{STATUS_META[r.status].label}</span>
                        {r.bottleneck && (
                          <span className="inline-flex items-center gap-1 rounded-sm bg-warning/15 px-1.5 text-2xs font-medium text-warning">
                            <AlertTriangle className="h-3 w-3" /> Bottleneck
                          </span>
                        )}
                        <span className="tabular ml-auto font-medium">{hours(r.avgHours)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-muted">
                        <div className="h-2 rounded-full" style={{ width: `${Math.max(r.pct, r.avgHours ? 2 : 0)}%`, background: SERIES[r.status] }} />
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-xs text-muted-foreground">Measured from each status change to the next, using a window function over the event log.</p>
              </ChartCard>
            </div>

            <ChartCard title="Open work by assignee">
              {data.workload.length ? (
                <ul className="space-y-2.5">
                  {data.workload.map((w) => (
                    <li key={w.user?.id ?? 'none'} className="grid grid-cols-[160px_1fr_32px] items-center gap-3 text-sm">
                      <span className="flex items-center gap-2 truncate">
                        <Avatar user={w.user} size={20} />
                        <span className={cn('truncate', !w.user && 'text-muted-foreground')}>{w.user?.name ?? 'Unassigned'}</span>
                      </span>
                      <div className="h-2 rounded-full bg-muted">
                        <div className="h-2 rounded-full bg-foreground/60" style={{ width: `${(w.open / maxLoad) * 100}%` }} />
                      </div>
                      <span className="tabular text-right font-medium">{w.open}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No open tasks.</p>
              )}
            </ChartCard>
          </div>
        )}
      </div>
    </div>
  );
}
