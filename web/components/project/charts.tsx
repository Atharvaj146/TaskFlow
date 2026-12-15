'use client';

import { useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { STATUS_META } from '@/lib/constants';
import type { Insights, TaskStatus } from '@/lib/types';
import { cn, formatDate } from '@/lib/utils';

/** Series colour per workflow state. Values live in globals.css so light/dark are each validated. */
export const SERIES: Record<TaskStatus, string> = {
  TODO: 'var(--chart-todo)',
  IN_PROGRESS: 'var(--chart-progress)',
  IN_REVIEW: 'var(--chart-review)',
  DONE: 'var(--chart-done)',
};

const axis = { stroke: 'var(--chart-ink)', fontSize: 11, tickLine: false, axisLine: false } as const;

export function Swatch({ status }: { status: TaskStatus }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: SERIES[status] }} />;
}

export function Legend({ items }: { items: TaskStatus[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((s) => (
        <li key={s} className="flex items-center gap-1.5">
          <Swatch status={s} /> {STATUS_META[s].label}
        </li>
      ))}
    </ul>
  );
}

/** Card with an optional table view, so no figure relies on colour alone. */
export function ChartCard({
  title,
  subtitle,
  legend,
  table,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  legend?: React.ReactNode;
  table?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={cn('rounded-lg border bg-card p-4 shadow-card', className)}>
      <header className="mb-3 flex items-start gap-3">
        <div className="flex-1">
          <h3 className="text-sm font-medium">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {table && (
          <button onClick={() => setAsTable((v) => !v)} className="rounded px-1.5 py-0.5 text-2xs text-muted-foreground hover:bg-muted hover:text-foreground">
            {asTable ? 'Chart' : 'Table'}
          </button>
        )}
      </header>
      {legend && !asTable && <div className="mb-2">{legend}</div>}
      {asTable ? <div className="scrollbar-thin max-h-64 overflow-auto">{table}</div> : children}
    </section>
  );
}

function TooltipBox({ title, rows }: { title: string; rows: Array<{ status?: TaskStatus; label: string; value: React.ReactNode }> }) {
  return (
    <div className="min-w-[150px] rounded-md border bg-card px-3 py-2 text-xs shadow-pop">
      <p className="mb-1.5 font-medium">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center gap-2 py-0.5 text-muted-foreground">
          {r.status && <Swatch status={r.status} />}
          <span className="flex-1">{r.label}</span>
          <span className="tabular font-medium text-foreground">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

const STACK: TaskStatus[] = ['DONE', 'IN_REVIEW', 'IN_PROGRESS', 'TODO'];

export function FlowChart({ flow }: { flow: Insights['flow'] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={flow} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis dataKey="date" {...axis} tickFormatter={(d: string) => formatDate(`${d}T12:00:00`)} minTickGap={32} />
        <YAxis {...axis} allowDecimals={false} width={44} />
        <Tooltip
          cursor={{ stroke: 'var(--chart-ink)', strokeDasharray: '3 3' }}
          content={({ active, payload }) =>
            active && payload?.length ? (
              <TooltipBox
                title={formatDate(`${(payload[0]!.payload as { date: string }).date}T12:00:00`, { month: 'short', day: 'numeric', year: 'numeric' })}
                rows={[...STACK].reverse().map((s) => ({ status: s, label: STATUS_META[s].label, value: (payload[0]!.payload as Record<string, number>)[s] }))}
              />
            ) : null
          }
        />
        {STACK.map((s) => (
          <Area
            key={s}
            type="linear"
            dataKey={s}
            stackId="flow"
            stroke="hsl(var(--card))"
            strokeWidth={2}
            fill={SERIES[s]}
            fillOpacity={0.9}
            isAnimationActive={false}
            activeDot={false}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function ThroughputChart({ data }: { data: Insights['throughput'] }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -20 }} barCategoryGap={6}>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis dataKey="week" {...axis} tickFormatter={(d: string) => formatDate(`${d}T12:00:00`)} minTickGap={16} />
        <YAxis {...axis} allowDecimals={false} width={44} />
        <Tooltip
          cursor={{ fill: 'hsl(var(--muted))' }}
          content={({ active, payload }) =>
            active && payload?.length ? (
              <TooltipBox
                title={`Week of ${formatDate(`${(payload[0]!.payload as { week: string }).week}T12:00:00`)}`}
                rows={[{ status: 'DONE', label: 'Completed', value: (payload[0]!.payload as { done: number }).done }]}
              />
            ) : null
          }
        />
        <Bar dataKey="done" fill={SERIES.DONE} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
