import crypto from 'crypto';
import request from 'supertest';
import { Role } from '@prisma/client';
import app from '../app';
import { prisma } from '../lib/prisma';
import { extractTaskNumbers } from '../services/github.service';
import { addMember, auth, cleanup, createProject, createTask, createWorkspace, registerUser, TestUser, uniq } from './helpers/fixtures';

describe('extractTaskNumbers', () => {
  it('finds keys in titles, bodies and branch names, case-insensitively', () => {
    expect(extractTaskNumbers('WEB', 'Fix login (WEB-12)', 'Also closes web-7', 'feat/web-42-oauth')).toEqual([12, 7, 42]);
  });
  it('ignores other projects and lookalikes', () => {
    expect(extractTaskNumbers('WEB', 'APP-3 and NEWEB-4 and WEB-x', null, 'web')).toEqual([]);
  });
});

describe('GitHub webhook integration', () => {
  let owner: TestUser;
  let member: TestUser;
  let workspaceId = '';
  let projectId = '';
  let webhookPath = '';
  let secret = '';
  const repo = 'acme/mobile';

  const deliver = (event: string, payload: object, opts: { id?: string; badSig?: boolean } = {}) => {
    const body = JSON.stringify(payload);
    const sig = 'sha256=' + crypto.createHmac('sha256', opts.badSig ? 'wrong' : secret).update(body).digest('hex');
    return request(app)
      .post(webhookPath)
      .set('Content-Type', 'application/json')
      .set('X-GitHub-Event', event)
      .set('X-GitHub-Delivery', opts.id ?? uniq('delivery'))
      .set('X-Hub-Signature-256', sig)
      .send(body);
  };

  const pr = (action: string, extra: Record<string, unknown> = {}) => ({
    action,
    repository: { full_name: repo },
    sender: { login: 'octocat' },
    pull_request: {
      number: 128,
      title: 'Add offline cache (MOB-1)',
      body: 'Implements caching',
      html_url: `https://github.com/${repo}/pull/128`,
      draft: false,
      merged: false,
      state: 'open',
      user: { login: 'octocat' },
      head: { ref: 'feat/mob-1-offline' },
      ...extra,
    },
  });

  beforeAll(async () => {
    [owner, member] = await Promise.all([registerUser('gh_owner'), registerUser('gh_member')]);
    workspaceId = await createWorkspace(owner);
    await addMember(owner, workspaceId, member, Role.MEMBER);
    projectId = (await createProject(owner, workspaceId, 'Mobile', 'MOB')).id;
  });

  afterAll(async () => {
    await cleanup([owner, member], [workspaceId]);
    await prisma.$disconnect();
  });

  it('only the project owner or an admin can connect a repository', async () => {
    const url = `/workspaces/${workspaceId}/projects/${projectId}/github`;
    expect((await request(app).put(url).set(auth(member)).send({ repoFullName: repo })).status).toBe(403);
    const res = await request(app).put(url).set(auth(owner)).send({ repoFullName: repo });
    expect(res.status).toBe(200);
    secret = res.body.secret;
    webhookPath = new URL(res.body.integration.webhookUrl).pathname;
    const stored = await prisma.githubIntegration.findUniqueOrThrow({ where: { projectId } });
    expect(stored.secretEncrypted).not.toContain(secret);
  });

  it('rejects deliveries with an invalid signature', async () => {
    const res = await deliver('ping', { zen: 'hi' }, { badSig: true });
    expect(res.status).toBe(401);
  });

  it('acknowledges ping events', async () => {
    const res = await deliver('ping', { zen: 'hi' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('processed');
  });

  it('links the PR and moves the task to review when a PR opens, idempotently', async () => {
    const task = await createTask(owner, workspaceId, projectId, { title: 'Offline cache' });
    expect(task.key).toBe('MOB-1');

    const id = uniq('delivery');
    const res = await deliver('pull_request', pr('opened'), { id });
    expect(res.status).toBe(200);
    expect(res.body.detail).toContain('MOB-1 → IN_REVIEW');

    const after = await prisma.task.findUniqueOrThrow({ where: { id: task.id }, include: { githubLinks: true } });
    expect(after.status).toBe('IN_REVIEW');
    expect(after.githubLinks[0]).toMatchObject({ number: 128, state: 'open' });

    const dup = await deliver('pull_request', pr('opened'), { id });
    expect(dup.body.status).toBe('duplicate');
    expect(await prisma.activityLog.count({ where: { entityId: task.id, action: 'task.status_changed' } })).toBe(1);
  });

  it('moves the task to Done when the PR merges and records GitHub as the actor', async () => {
    const res = await deliver('pull_request', pr('closed', { merged: true, state: 'closed' }));
    expect(res.status).toBe(200);
    const task = await prisma.task.findFirstOrThrow({ where: { projectId, number: 1 }, include: { githubLinks: true } });
    expect(task.status).toBe('DONE');
    expect(task.completedAt).not.toBeNull();
    expect(task.githubLinks[0]!.state).toBe('merged');

    const log = await prisma.activityLog.findFirstOrThrow({
      where: { entityId: task.id, action: 'task.status_changed' },
      orderBy: { createdAt: 'desc' },
    });
    expect(log.userId).toBeNull();
    expect(log.metadata).toMatchObject({ from: 'IN_REVIEW', to: 'DONE', source: 'github', pr: 128 });
  });

  it('ignores pull requests from repositories that are not linked', async () => {
    const res = await deliver('pull_request', { ...pr('opened'), repository: { full_name: 'evil/fork' } });
    expect(res.body.status).toBe('ignored');
  });
});
