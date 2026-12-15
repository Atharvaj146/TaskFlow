import request from 'supertest';
import { Role } from '@prisma/client';
import app from '../app';
import { prisma } from '../lib/prisma';
import { addMember, auth, cleanup, createProject, createTask, createWorkspace, registerUser, TestUser } from './helpers/fixtures';

describe('Public roadmap, voting and feedback', () => {
  let owner: TestUser;
  let member: TestUser;
  let workspaceId = '';
  let projectId = '';
  let slug = '';
  let publicTaskId = '';
  let privateTaskId = '';

  beforeAll(async () => {
    [owner, member] = await Promise.all([registerUser('pub_owner'), registerUser('pub_member')]);
    workspaceId = await createWorkspace(owner);
    await addMember(owner, workspaceId, member, Role.MEMBER);
    projectId = (await createProject(owner, workspaceId, 'Roadmap', 'RMP')).id;
    publicTaskId = (await createTask(owner, workspaceId, projectId, { title: 'Public thing', isPublic: true, assigneeId: member.id })).id;
    privateTaskId = (await createTask(owner, workspaceId, projectId, { title: 'Secret thing' })).id;
  });

  afterAll(async () => {
    await cleanup([owner, member], [workspaceId]);
    await prisma.$disconnect();
  });

  it('is private until published by the owner', async () => {
    const settings = `/workspaces/${workspaceId}/projects/${projectId}/roadmap`;
    expect((await request(app).patch(settings).set(auth(member)).send({ isPublic: true })).status).toBe(403);

    const res = await request(app).patch(settings).set(auth(owner)).send({ isPublic: true });
    expect(res.status).toBe(200);
    slug = res.body.project.publicSlug;
    expect(slug).toMatch(/-rmp$/);
  });

  it('shows only public items and never leaks assignees', async () => {
    const res = await request(app).get(`/public/roadmaps/${slug}`);
    expect(res.status).toBe(200);
    const all = [...res.body.columns.planned, ...res.body.columns.inProgress, ...res.body.columns.shipped];
    expect(all.map((t: { id: string }) => t.id)).toEqual([publicTaskId]);
    expect(JSON.stringify(res.body)).not.toContain(member.email);
    expect(JSON.stringify(res.body)).not.toContain(privateTaskId);
  });

  it('counts one vote per visitor and supports un-voting', async () => {
    const agent = request.agent(app);
    const first = await agent.post(`/public/roadmaps/${slug}/tasks/${publicTaskId}/vote`);
    expect(first.body).toEqual({ votes: 1, voted: true });
    const again = await agent.post(`/public/roadmaps/${slug}/tasks/${publicTaskId}/vote`);
    expect(again.body.votes).toBe(1);

    const other = await request(app).post(`/public/roadmaps/${slug}/tasks/${publicTaskId}/vote`);
    expect(other.body.votes).toBe(2);

    expect((await agent.get(`/public/roadmaps/${slug}/my-votes`)).body.taskIds).toEqual([publicTaskId]);
    expect((await agent.delete(`/public/roadmaps/${slug}/tasks/${publicTaskId}/vote`)).body.votes).toBe(1);

    expect((await request(app).post(`/public/roadmaps/${slug}/tasks/${privateTaskId}/vote`)).status).toBe(404);
  });

  it('collects feedback (dropping honeypot spam) and lets the team triage it into a task', async () => {
    const ok = await request(app).post(`/public/roadmaps/${slug}/feedback`).send({ title: 'Add dark mode', body: 'Please!', name: 'Ana' });
    expect(ok.status).toBe(201);
    const spam = await request(app).post(`/public/roadmaps/${slug}/feedback`).send({ title: 'Buy now', website: 'http://spam' });
    expect(spam.status).toBe(201);

    const inbox = await request(app).get(`/workspaces/${workspaceId}/projects/${projectId}/feedback?status=NEW`).set(auth(member));
    expect(inbox.body.feedback.map((f: { title: string }) => f.title)).toEqual(['Add dark mode']);

    const ownerNotes = await request(app).get('/notifications').set(auth(owner));
    expect(ownerNotes.body.notifications.some((n: { type: string }) => n.type === 'FEEDBACK')).toBe(true);

    const id = inbox.body.feedback[0].id;
    const accept = await request(app).post(`/workspaces/${workspaceId}/projects/${projectId}/feedback/${id}/accept`).set(auth(member));
    expect(accept.status).toBe(201);
    expect(accept.body.task).toMatchObject({ title: 'Add dark mode', isPublic: true });
    expect(accept.body.task.description).toContain('Ana');

    const twice = await request(app).post(`/workspaces/${workspaceId}/projects/${projectId}/feedback/${id}/accept`).set(auth(member));
    expect(twice.status).toBe(409);
  });

  it('returns 404 once the roadmap is unpublished', async () => {
    await request(app).patch(`/workspaces/${workspaceId}/projects/${projectId}/roadmap`).set(auth(owner)).send({ isPublic: false });
    expect((await request(app).get(`/public/roadmaps/${slug}`)).status).toBe(404);
  });
});
