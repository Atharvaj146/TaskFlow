import request from 'supertest';
import { Role, TaskStatus } from '@prisma/client';
import app from '../app';
import { prisma } from '../lib/prisma';
import {
  addMember,
  auth,
  cleanup,
  createProject,
  createTask,
  createWorkspace,
  registerUser,
  TestUser,
} from './helpers/fixtures';

describe('Tasks v2: keys, ordering, concurrency, labels, permissions, comments', () => {
  let admin: TestUser;
  let member: TestUser;
  let viewer: TestUser;
  let workspaceId = '';
  let projectId = '';
  let base = '';

  beforeAll(async () => {
    [admin, member, viewer] = await Promise.all([registerUser('t2_admin'), registerUser('t2_member'), registerUser('t2_viewer')]);
    workspaceId = await createWorkspace(admin);
    await addMember(admin, workspaceId, member, Role.MEMBER);
    await addMember(admin, workspaceId, viewer, Role.VIEWER);
    projectId = (await createProject(admin, workspaceId, 'Mobile App', 'APP')).id;
    base = `/workspaces/${workspaceId}/projects/${projectId}/tasks`;
  });

  afterAll(async () => {
    await cleanup([admin, member, viewer], [workspaceId]);
    await prisma.$disconnect();
  });

  it('numbers tasks per project and exposes human keys', async () => {
    const a = await createTask(admin, workspaceId, projectId, { title: 'First' });
    const b = await createTask(admin, workspaceId, projectId, { title: 'Second' });
    expect(a.key).toBe(`APP-${a.number}`);
    expect(b.number).toBe(a.number + 1);
  });

  it('rejects a duplicate project key in the same workspace', async () => {
    const res = await request(app).post(`/workspaces/${workspaceId}/projects`).set(auth(admin)).send({ name: 'Other', key: 'APP' });
    expect(res.status).toBe(409);
  });

  it('persists drag-and-drop order inside a column without logging reorders', async () => {
    const col = await prisma.task.findMany({ where: { projectId } });
    await prisma.task.deleteMany({ where: { id: { in: col.map((t) => t.id) } } });

    const a = await createTask(admin, workspaceId, projectId, { title: 'A' });
    const b = await createTask(admin, workspaceId, projectId, { title: 'B' });
    const c = await createTask(admin, workspaceId, projectId, { title: 'C' });

    const order = async () =>
      (await request(app).get(`${base}/board`).set(auth(admin))).body.tasks
        .filter((t: { status: string }) => t.status === 'TODO')
        .map((t: { title: string }) => t.title);

    // New tasks go to the top of the column.
    expect(await order()).toEqual(['C', 'B', 'A']);

    // Drop A between C and B.
    const move = await request(app).post(`${base}/${a.id}/move`).set(auth(member)).send({ status: 'TODO', afterId: c.id });
    expect(move.status).toBe(200);
    expect(await order()).toEqual(['C', 'A', 'B']);

    // Drop C at the very bottom (below B).
    await request(app).post(`${base}/${c.id}/move`).set(auth(member)).send({ status: 'TODO', afterId: b.id });
    expect(await order()).toEqual(['A', 'B', 'C']);

    const logs = await prisma.activityLog.count({ where: { entityId: a.id, action: 'task.status_changed' } });
    expect(logs).toBe(0);

    // A cross-column move is logged exactly once.
    await request(app).post(`${base}/${b.id}/move`).set(auth(member)).send({ status: 'IN_PROGRESS' });
    const moved = await prisma.activityLog.findMany({ where: { entityId: b.id, action: 'task.status_changed' } });
    expect(moved).toHaveLength(1);
    expect(moved[0]!.metadata).toEqual({ from: 'TODO', to: 'IN_PROGRESS' });
  });

  it('keeps ordering stable after many bisections in the same gap (rebalancing)', async () => {
    const x = await createTask(admin, workspaceId, projectId, { title: 'X', status: TaskStatus.IN_REVIEW });
    const y = await createTask(admin, workspaceId, projectId, { title: 'Y', status: TaskStatus.IN_REVIEW });
    // Repeatedly insert directly below Y (top is Y, then X)
    let last = y.id;
    for (let i = 0; i < 60; i++) {
      const t = await createTask(admin, workspaceId, projectId, { title: `N${i}`, status: TaskStatus.IN_REVIEW });
      await request(app).post(`${base}/${t.id}/move`).set(auth(admin)).send({ status: 'IN_REVIEW', afterId: last }).expect(200);
      last = t.id;
    }
    const board = (await request(app).get(`${base}/board`).set(auth(admin))).body.tasks.filter(
      (t: { status: string }) => t.status === 'IN_REVIEW'
    );
    const titles = board.map((t: { title: string }) => t.title);
    expect(titles[0]).toBe('Y');
    expect(titles.at(-1)).toBe('X');
    expect(titles.slice(1, 61)).toEqual(Array.from({ length: 60 }, (_, i) => `N${i}`));
  });

  it('returns exact per-column counts even when Done is truncated', async () => {
    for (let i = 0; i < 3; i++) await createTask(admin, workspaceId, projectId, { title: `Done ${i}`, status: TaskStatus.DONE });
    const res = await request(app).get(`${base}/board?doneLimit=1`).set(auth(viewer));
    expect(res.status).toBe(200);
    expect(res.body.counts.DONE).toBeGreaterThanOrEqual(3);
    expect(res.body.tasks.filter((t: { status: string }) => t.status === 'DONE')).toHaveLength(1);
  });

  it('detects concurrent edits with optimistic versioning (409 + latest copy)', async () => {
    const t = await createTask(admin, workspaceId, projectId, { title: 'Contended' });
    const first = await request(app).patch(`${base}/${t.id}`).set(auth(admin)).send({ title: 'Edit by admin', version: t.version });
    expect(first.status).toBe(200);
    expect(first.body.task.version).toBe(t.version + 1);

    const stale = await request(app).patch(`${base}/${t.id}`).set(auth(member)).send({ title: 'Edit by member', version: t.version });
    expect(stale.status).toBe(409);
    expect(stale.body.details.task.title).toBe('Edit by admin');
  });

  it('does not write or log anything for a no-op update', async () => {
    const t = await createTask(admin, workspaceId, projectId, { title: 'Same' });
    const before = await prisma.activityLog.count({ where: { entityId: t.id } });
    const res = await request(app).patch(`${base}/${t.id}`).set(auth(admin)).send({ title: 'Same' });
    expect(res.status).toBe(200);
    expect(res.body.task.version).toBe(t.version);
    expect(await prisma.activityLog.count({ where: { entityId: t.id } })).toBe(before);
  });

  it('supports workspace labels, label filtering and rejects foreign labels', async () => {
    const label = await request(app).post(`/workspaces/${workspaceId}/labels`).set(auth(member)).send({ name: 'Bug', color: 'red' });
    expect(label.status).toBe(201);
    const t = await createTask(member, workspaceId, projectId, { title: 'Labelled', labelIds: [label.body.label.id] });
    expect(t.labels).toEqual([expect.objectContaining({ name: 'Bug', color: 'red' })]);

    const filtered = await request(app).get(`${base}?labelId=${label.body.label.id}`).set(auth(viewer));
    expect(filtered.body.tasks.map((x: { id: string }) => x.id)).toEqual([t.id]);

    const otherWs = await createWorkspace(member, 'Other');
    const foreign = await request(app).post(`/workspaces/${otherWs}/labels`).set(auth(member)).send({ name: 'X' });
    const bad = await request(app).patch(`${base}/${t.id}`).set(auth(member)).send({ labelIds: [foreign.body.label.id] });
    expect(bad.status).toBe(400);
    await prisma.workspace.delete({ where: { id: otherWs } });

    const updated = await request(app).patch(`${base}/${t.id}`).set(auth(member)).send({ labelIds: [] });
    expect(updated.body.task.labels).toEqual([]);
    const log = await prisma.activityLog.findFirst({ where: { entityId: t.id, action: 'task.updated' }, orderBy: { createdAt: 'desc' } });
    expect(log?.metadata).toEqual({ changes: { labels: { from: ['Bug'], to: [] } } });
  });

  it('only lets the creator or an admin delete a task', async () => {
    const adminTask = await createTask(admin, workspaceId, projectId, { title: 'Admin owned' });
    const denied = await request(app).delete(`${base}/${adminTask.id}`).set(auth(member));
    expect(denied.status).toBe(403);

    const own = await createTask(member, workspaceId, projectId, { title: 'Member owned' });
    expect((await request(app).delete(`${base}/${own.id}`).set(auth(member))).status).toBe(200);
    expect((await request(app).delete(`${base}/${adminTask.id}`).set(auth(admin))).status).toBe(200);
  });

  it('only lets the project owner or an admin delete a project', async () => {
    const proj = await createProject(admin, workspaceId, 'Owned by admin');
    const denied = await request(app).delete(`/workspaces/${workspaceId}/projects/${proj.id}`).set(auth(member));
    expect(denied.status).toBe(403);
    const ok = await request(app).delete(`/workspaces/${workspaceId}/projects/${proj.id}`).set(auth(admin));
    expect(ok.status).toBe(200);
  });

  it('comments notify mentioned members and task watchers', async () => {
    const t = await createTask(admin, workspaceId, projectId, { title: 'Discuss', assigneeId: member.id });

    // Assigning notified the member.
    const assigned = await request(app).get('/notifications').set(auth(member));
    expect(assigned.body.notifications.some((n: { type: string; taskId: string }) => n.type === 'ASSIGNED' && n.taskId === t.id)).toBe(true);

    const comment = await request(app)
      .post(`${base}/${t.id}/comments`)
      .set(auth(member))
      .send({ body: 'Hey @viewer can you check?', mentionIds: [viewer.id, 'not-a-member'] });
    expect(comment.status).toBe(201);

    const viewerInbox = await request(app).get('/notifications?unread=true').set(auth(viewer));
    expect(viewerInbox.body.unreadCount).toBe(1);
    expect(viewerInbox.body.notifications[0]).toMatchObject({ type: 'MENTION', taskId: t.id, actor: { id: member.id } });

    const adminInbox = await request(app).get('/notifications').set(auth(admin));
    expect(adminInbox.body.notifications.some((n: { type: string }) => n.type === 'COMMENT')).toBe(true);

    await request(app).post('/notifications/read').set(auth(viewer)).send({});
    expect((await request(app).get('/notifications?unread=true').set(auth(viewer))).body.unreadCount).toBe(0);

    // Viewers can read but not comment; others cannot edit someone else's comment.
    expect((await request(app).post(`${base}/${t.id}/comments`).set(auth(viewer)).send({ body: 'x' })).status).toBe(403);
    const edit = await request(app).patch(`${base}/${t.id}/comments/${comment.body.comment.id}`).set(auth(admin)).send({ body: 'hijack' });
    expect(edit.status).toBe(403);
    const list = await request(app).get(`${base}/${t.id}/comments`).set(auth(viewer));
    expect(list.body.comments).toHaveLength(1);
  });
});
