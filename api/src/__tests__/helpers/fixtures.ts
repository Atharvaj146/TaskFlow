import request from 'supertest';
import { Role } from '@prisma/client';
import app from '../../app';
import { prisma } from '../../lib/prisma';

let seq = 0;
const runId = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

export interface TestUser {
  id: string;
  email: string;
  password: string;
  name: string;
  token: string;
  cookie: string;
}

export function uniq(prefix: string) {
  seq += 1;
  return `${prefix}_${runId}_${seq}`;
}

export function refreshCookieFrom(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('refreshToken='));
  return cookie ? cookie.split(';')[0]! : '';
}

export async function registerUser(prefix = 'user'): Promise<TestUser> {
  const email = `${uniq(prefix)}@example.com`.toLowerCase();
  const password = 'Password123!';
  const name = prefix.replace(/_/g, ' ');
  const res = await request(app).post('/auth/register').send({ email, password, name });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { id: res.body.user.id, email, password, name, token: res.body.accessToken, cookie: refreshCookieFrom(res) };
}

export const auth = (u: TestUser) => ({ Authorization: `Bearer ${u.token}` });

export async function createWorkspace(owner: TestUser, name = 'Test Workspace') {
  const res = await request(app).post('/workspaces').set(auth(owner)).send({ name, slug: uniq('ws').replace(/_/g, '-') });
  if (res.status !== 201) throw new Error(`workspace failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.workspace.id as string;
}

export async function addMember(owner: TestUser, workspaceId: string, member: TestUser, role: Role) {
  const res = await request(app).post(`/workspaces/${workspaceId}/invite`).set(auth(owner)).send({ email: member.email, role });
  if (res.status !== 201) throw new Error(`add member failed: ${res.status} ${JSON.stringify(res.body)}`);
}

export async function createProject(user: TestUser, workspaceId: string, name = 'Backend API', key?: string) {
  const res = await request(app)
    .post(`/workspaces/${workspaceId}/projects`)
    .set(auth(user))
    .send({ name, ...(key ? { key } : {}) });
  if (res.status !== 201) throw new Error(`project failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.project as { id: string; key: string };
}

export async function createTask(user: TestUser, workspaceId: string, projectId: string, body: Record<string, unknown>) {
  const res = await request(app).post(`/workspaces/${workspaceId}/projects/${projectId}/tasks`).set(auth(user)).send(body);
  if (res.status !== 201) throw new Error(`task failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.task;
}

/** Remove everything a test file created. Workspaces first (cascades), then users. */
export async function cleanup(users: TestUser[], workspaceIds: string[] = []) {
  const ids = users.map((u) => u.id);
  await prisma.workspace.deleteMany({ where: { OR: [{ id: { in: workspaceIds } }, { ownerId: { in: ids } }] } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
