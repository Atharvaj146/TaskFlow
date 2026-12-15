import request from 'supertest';
import { TaskStatus } from '@prisma/client';
import app from '../app';
import { prisma } from '../lib/prisma';
import { dailyFlow, replay, ReplayEvent } from '../services/timeline.service';
import { auth, cleanup, createProject, createTask, createWorkspace, registerUser, sleep, TestUser } from './helpers/fixtures';

const ev = (taskId: string, action: string, iso: string, metadata: Record<string, unknown> = {}): ReplayEvent => ({
  id: `${taskId}-${action}-${iso}`,
  taskId,
  action,
  at: new Date(iso),
  metadata,
});

describe('Board replay (pure)', () => {
  const events: ReplayEvent[] = [
    ev('a', 'task.created', '2026-01-01T10:00:00Z', { title: 'A', status: 'TODO', priority: 'LOW', number: 1 }),
    ev('b', 'task.created', '2026-01-01T11:00:00Z', { title: 'B', status: 'TODO', priority: 'HIGH', number: 2 }),
    ev('a', 'task.status_changed', '2026-01-02T09:00:00Z', { from: 'TODO', to: 'IN_PROGRESS' }),
    ev('a', 'task.updated', '2026-01-02T10:00:00Z', { changes: { title: { from: 'A', to: 'A renamed' } } }),
    ev('b', 'task.deleted', '2026-01-03T09:00:00Z', {}),
    ev('a', 'task.status_changed', '2026-01-04T09:00:00Z', { from: 'IN_PROGRESS', to: 'DONE' }),
  ];

  it('rebuilds the board at any instant', () => {
    expect(replay(events, new Date('2026-01-01T10:30:00Z')).size).toBe(1);

    const day2 = replay(events, new Date('2026-01-02T12:00:00Z'));
    expect(day2.get('a')).toMatchObject({ title: 'A renamed', status: 'IN_PROGRESS' });
    expect(day2.get('b')).toMatchObject({ status: 'TODO', priority: 'HIGH' });

    const day3 = replay(events, new Date('2026-01-03T12:00:00Z'));
    expect(day3.has('b')).toBe(false);
    expect(replay(events, new Date('2026-02-01')).get('a')?.status).toBe('DONE');
  });

  it('builds a daily cumulative-flow series in one sweep', () => {
    const flow = dailyFlow(events, new Date('2026-01-01T00:00:00Z'), new Date('2026-01-04T12:00:00Z'));
    expect(flow.map((d) => d.date)).toEqual(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
    expect(flow[0]).toMatchObject({ TODO: 2, IN_PROGRESS: 0, DONE: 0 });
    expect(flow[1]).toMatchObject({ TODO: 1, IN_PROGRESS: 1 });
    expect(flow[2]).toMatchObject({ TODO: 0, IN_PROGRESS: 1 });
    expect(flow[3]).toMatchObject({ IN_PROGRESS: 0, DONE: 1 });
  });
});

describe('Time travel & insights endpoints', () => {
  let user: TestUser;
  let outsider: TestUser;
  let workspaceId = '';
  let projectId = '';

  beforeAll(async () => {
    [user, outsider] = await Promise.all([registerUser('ins_user'), registerUser('ins_out')]);
    workspaceId = await createWorkspace(user);
    projectId = (await createProject(user, workspaceId, 'Insightful')).id;
  });

  afterAll(async () => {
    await cleanup([user, outsider], [workspaceId]);
    await prisma.$disconnect();
  });

  it('snapshot returns the board exactly as it was in the past', async () => {
    const base = `/workspaces/${workspaceId}/projects/${projectId}`;
    const t = await createTask(user, workspaceId, projectId, { title: 'Ship it' });
    await sleep(30);
    const beforeMove = new Date().toISOString();
    await sleep(30);
    await request(app).post(`${base}/tasks/${t.id}/move`).set(auth(user)).send({ status: 'IN_PROGRESS' }).expect(200);
    await sleep(30);
    await request(app).patch(`${base}/tasks/${t.id}`).set(auth(user)).send({ status: 'DONE' }).expect(200);

    const past = await request(app).get(`${base}/insights/snapshot?at=${beforeMove}`).set(auth(user));
    expect(past.status).toBe(200);
    expect(past.body.tasks).toEqual([expect.objectContaining({ id: t.id, status: TaskStatus.TODO })]);

    const now = await request(app).get(`${base}/insights/snapshot?at=${new Date().toISOString()}`).set(auth(user));
    expect(now.body.counts.DONE).toBe(1);

    const history = await request(app).get(`${base}/insights/history`).set(auth(user));
    expect(history.body.events.map((e: { action: string }) => e.action)).toEqual([
      'task.created',
      'task.status_changed',
      'task.status_changed',
    ]);
  });

  it('computes cycle time, throughput and flow with SQL + replay', async () => {
    const res = await request(app).get(`/workspaces/${workspaceId}/projects/${projectId}/insights?days=14`).set(auth(user));
    expect(res.status).toBe(200);
    expect(res.body.cycleTime.samples).toBe(1);
    expect(res.body.cycleTime.p50Hours).toEqual(expect.any(Number));
    expect(res.body.leadTime.samples).toBe(1);
    expect(res.body.summary).toMatchObject({ completed: 1, open: 0 });
    expect(res.body.throughput.reduce((s: number, w: { done: number }) => s + w.done, 0)).toBe(1);
    expect(res.body.flow).toHaveLength(15);
    expect(res.body.flow.at(-1)).toMatchObject({ DONE: 1 });
  });

  it('is isolated to workspace members', async () => {
    const res = await request(app).get(`/workspaces/${workspaceId}/projects/${projectId}/insights`).set(auth(outsider));
    expect(res.status).toBe(403);
  });
});
