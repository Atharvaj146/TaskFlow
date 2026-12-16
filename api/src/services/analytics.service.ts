import { Prisma, TaskStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { dailyFlow, loadProjectEvents } from './timeline.service';

const DAY = 24 * 60 * 60 * 1000;

interface CycleRow {
  cycle_n: number;
  cycle_p50: number | null;
  cycle_p85: number | null;
  lead_n: number;
  lead_p50: number | null;
  lead_p85: number | null;
}

/**
 * Cycle time  = first move into IN_PROGRESS → last move into DONE.
 * Lead time   = creation → last move into DONE.
 * Computed in Postgres with FILTERed aggregates and percentile_cont.
 */
async function flowTimes(projectId: string, since: Date) {
  const [row] = await prisma.$queryRaw<CycleRow[]>(Prisma.sql`
    WITH moves AS (
      SELECT "entityId" AS task_id, "createdAt" AS at, metadata->>'to' AS to_status
      FROM activity_logs
      WHERE "projectId" = ${projectId} AND action = 'task.status_changed'
    ),
    created AS (
      SELECT "entityId" AS task_id, MIN("createdAt") AS created_at
      FROM activity_logs
      WHERE "projectId" = ${projectId} AND action = 'task.created'
      GROUP BY "entityId"
    ),
    per_task AS (
      SELECT task_id,
             MIN(at) FILTER (WHERE to_status = 'IN_PROGRESS') AS started_at,
             MAX(at) FILTER (WHERE to_status = 'DONE')        AS done_at
      FROM moves
      GROUP BY task_id
    ),
    durations AS (
      SELECT EXTRACT(EPOCH FROM (p.done_at - p.started_at)) AS cycle_s,
             EXTRACT(EPOCH FROM (p.done_at - c.created_at)) AS lead_s
      FROM per_task p
      LEFT JOIN created c USING (task_id)
      WHERE p.done_at >= ${since}
    )
    SELECT
      COUNT(cycle_s) FILTER (WHERE cycle_s > 0)::int                                            AS cycle_n,
      percentile_cont(0.5)  WITHIN GROUP (ORDER BY cycle_s) FILTER (WHERE cycle_s > 0)          AS cycle_p50,
      percentile_cont(0.85) WITHIN GROUP (ORDER BY cycle_s) FILTER (WHERE cycle_s > 0)          AS cycle_p85,
      COUNT(lead_s) FILTER (WHERE lead_s > 0)::int                                              AS lead_n,
      percentile_cont(0.5)  WITHIN GROUP (ORDER BY lead_s)  FILTER (WHERE lead_s > 0)           AS lead_p50,
      percentile_cont(0.85) WITHIN GROUP (ORDER BY lead_s)  FILTER (WHERE lead_s > 0)           AS lead_p85
    FROM durations
  `);

  const toHours = (s: number | null) => (s === null ? null : Math.round((Number(s) / 3600) * 10) / 10);
  return {
    cycleTime: { samples: row?.cycle_n ?? 0, p50Hours: toHours(row?.cycle_p50 ?? null), p85Hours: toHours(row?.cycle_p85 ?? null) },
    leadTime: { samples: row?.lead_n ?? 0, p50Hours: toHours(row?.lead_p50 ?? null), p85Hours: toHours(row?.lead_p85 ?? null) },
  };
}

/**
 * Average time a task sits in each column, using LEAD() over each task's
 * ordered status transitions. Highlights the bottleneck column.
 */
async function timeInStatus(projectId: string, since: Date) {
  const rows = await prisma.$queryRaw<Array<{ status: string; avg_s: number; spans: number }>>(Prisma.sql`
    WITH transitions AS (
      SELECT "entityId" AS task_id, "createdAt" AS at,
             CASE action
               WHEN 'task.created' THEN metadata->>'status'
               WHEN 'task.deleted' THEN 'DELETED'
               ELSE metadata->>'to'
             END AS status
      FROM activity_logs
      WHERE "projectId" = ${projectId}
        AND action IN ('task.created', 'task.status_changed', 'task.deleted')
    ),
    spans AS (
      SELECT task_id, status, at,
             COALESCE(LEAD(at) OVER (PARTITION BY task_id ORDER BY at), NOW()) AS until
      FROM transitions
    )
    SELECT status,
           AVG(EXTRACT(EPOCH FROM (until - at)))::float AS avg_s,
           COUNT(*)::int                                AS spans
    FROM spans
    WHERE status IN ('TODO', 'IN_PROGRESS', 'IN_REVIEW') AND until >= ${since}
    GROUP BY status
  `);

  const result: Record<'TODO' | 'IN_PROGRESS' | 'IN_REVIEW', { avgHours: number | null; samples: number }> = {
    TODO: { avgHours: null, samples: 0 },
    IN_PROGRESS: { avgHours: null, samples: 0 },
    IN_REVIEW: { avgHours: null, samples: 0 },
  };
  for (const r of rows) {
    const key = r.status as keyof typeof result;
    if (key in result) result[key] = { avgHours: Math.round((Number(r.avg_s) / 3600) * 10) / 10, samples: r.spans };
  }
  return result;
}

async function weeklyThroughput(projectId: string, since: Date) {
  const rows = await prisma.$queryRaw<Array<{ week: Date; done: number }>>(Prisma.sql`
    SELECT date_trunc('week', "createdAt") AS week, COUNT(DISTINCT "entityId")::int AS done
    FROM activity_logs
    WHERE "projectId" = ${projectId}
      AND action = 'task.status_changed'
      AND metadata->>'to' = 'DONE'
      AND "createdAt" >= ${since}
    GROUP BY 1
    ORDER BY 1
  `);
  return rows.map((r) => ({ week: r.week.toISOString().slice(0, 10), done: r.done }));
}

async function workload(projectId: string) {
  const grouped = await prisma.task.groupBy({
    by: ['assigneeId'],
    where: { projectId, status: { not: TaskStatus.DONE } },
    _count: { _all: true },
  });
  const ids = grouped.map((g) => g.assigneeId).filter((id): id is string => Boolean(id));
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, avatarUrl: true } });
  const byId = new Map(users.map((u) => [u.id, u]));
  return grouped
    .map((g) => ({
      user: g.assigneeId ? (byId.get(g.assigneeId) ?? null) : null,
      open: g._count._all,
    }))
    .sort((a, b) => b.open - a.open);
}

export async function getInsights(projectId: string, days: number) {
  const now = new Date();
  const since = new Date(now.getTime() - days * DAY);

  const [times, statusTimes, throughput, load, open, overdue, completed, created, { events }] = await Promise.all([
    flowTimes(projectId, since),
    timeInStatus(projectId, since),
    weeklyThroughput(projectId, since),
    workload(projectId),
    prisma.task.count({ where: { projectId, status: { not: TaskStatus.DONE } } }),
    // Due dates are stored at local noon: a task is overdue once its whole due day has passed.
    prisma.task.count({ where: { projectId, status: { not: TaskStatus.DONE }, dueDate: { lt: new Date(now.getTime() - 12 * 60 * 60 * 1000) } } }),
    prisma.task.count({ where: { projectId, status: TaskStatus.DONE, completedAt: { gte: since } } }),
    prisma.task.count({ where: { projectId, createdAt: { gte: since } } }),
    loadProjectEvents(projectId),
  ]);

  return {
    range: { days, from: since.toISOString(), to: now.toISOString() },
    summary: { open, overdue, completed, created },
    ...times,
    timeInStatus: statusTimes,
    throughput,
    flow: dailyFlow(events, since, now),
    workload: load,
  };
}
