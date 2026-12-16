import request from 'supertest';
import { Role } from '@prisma/client';
import app from '../app';
import { prisma } from '../lib/prisma';
import { addMember, auth, cleanup, createProject, createTask, createWorkspace, registerUser, TestUser } from './helpers/fixtures';

describe('Workspaces v2: invite links, members, ownership, activity feed', () => {
  let owner: TestUser;
  let member: TestUser;
  let joiner: TestUser;
  let late: TestUser;
  let workspaceId = '';

  beforeAll(async () => {
    [owner, member, joiner, late] = await Promise.all([
      registerUser('w2_owner'),
      registerUser('w2_member'),
      registerUser('w2_joiner'),
      registerUser('w2_late'),
    ]);
    workspaceId = await createWorkspace(owner, 'Invite Corp');
    await addMember(owner, workspaceId, member, Role.MEMBER);
  });

  afterAll(async () => {
    await cleanup([owner, member, joiner, late], [workspaceId]);
    await prisma.$disconnect();
  });

  it('creates single-use invite links that work for people without access', async () => {
    expect((await request(app).post(`/workspaces/${workspaceId}/invites`).set(auth(member)).send({})).status).toBe(403);

    const created = await request(app)
      .post(`/workspaces/${workspaceId}/invites`)
      .set(auth(owner))
      .send({ role: 'VIEWER', maxUses: 1, expiresInDays: 3 });
    expect(created.status).toBe(201);
    const token = created.body.url.split('/invite/')[1];

    // The raw token is never stored.
    expect(await prisma.invite.count({ where: { tokenHash: token } })).toBe(0);

    const preview = await request(app).get(`/invites/${token}`);
    expect(preview.status).toBe(200);
    expect(preview.body.invite).toMatchObject({ valid: true, role: 'VIEWER', workspace: { name: 'Invite Corp' } });

    const accept = await request(app).post(`/invites/${token}/accept`).set(auth(joiner));
    expect(accept.status).toBe(201);
    const membership = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: joiner.id } } });
    expect(membership?.role).toBe(Role.VIEWER);

    const second = await request(app).post(`/invites/${token}/accept`).set(auth(late));
    expect(second.status).toBe(410);
  });

  it('revoked invites stop working', async () => {
    const created = await request(app).post(`/workspaces/${workspaceId}/invites`).set(auth(owner)).send({});
    const token = created.body.url.split('/invite/')[1];
    expect((await request(app).delete(`/workspaces/${workspaceId}/invites/${created.body.invite.id}`).set(auth(owner))).status).toBe(200);
    const preview = await request(app).get(`/invites/${token}`);
    expect(preview.body.invite.valid).toBe(false);
    expect((await request(app).post(`/invites/${token}/accept`).set(auth(late))).status).toBe(410);
  });

  it('lets admins change roles but never the owner', async () => {
    const promote = await request(app).patch(`/workspaces/${workspaceId}/members/${joiner.id}`).set(auth(owner)).send({ role: 'MEMBER' });
    expect(promote.status).toBe(200);
    expect(promote.body.membership.role).toBe('MEMBER');

    const demoteOwner = await request(app).patch(`/workspaces/${workspaceId}/members/${owner.id}`).set(auth(owner)).send({ role: 'VIEWER' });
    expect(demoteOwner.status).toBe(403);

    const byMember = await request(app).patch(`/workspaces/${workspaceId}/members/${joiner.id}`).set(auth(member)).send({ role: 'ADMIN' });
    expect(byMember.status).toBe(403);
  });

  it('removing a member unassigns their tasks and revokes access', async () => {
    const project = await createProject(owner, workspaceId, 'Removal');
    const t = await createTask(owner, workspaceId, project.id, { title: 'Theirs', assigneeId: joiner.id });

    const res = await request(app).delete(`/workspaces/${workspaceId}/members/${joiner.id}`).set(auth(owner));
    expect(res.status).toBe(200);
    const after = await prisma.task.findUnique({ where: { id: t.id } });
    expect(after?.assigneeId).toBeNull();
    // Version bump protects later edits; the log keeps history replay truthful.
    expect(after?.version).toBe(t.version + 1);
    const log = await prisma.activityLog.findFirst({ where: { taskId: t.id, action: 'task.updated' }, orderBy: { createdAt: 'desc' } });
    expect(log?.metadata).toMatchObject({ changes: { assigneeId: { from: joiner.id, to: null } } });
    expect((await request(app).get(`/workspaces/${workspaceId}`).set(auth(joiner))).status).toBe(403);
  });

  it('existing members can reuse an expired link; demo accounts cannot join', async () => {
    const created = await request(app).post(`/workspaces/${workspaceId}/invites`).set(auth(owner)).send({ maxUses: 1 });
    const token = created.body.url.split('/invite/')[1];
    await prisma.invite.update({ where: { id: created.body.invite.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const again = await request(app).post(`/invites/${token}/accept`).set(auth(member));
    expect(again.status).toBe(200);
    expect(again.body.alreadyMember).toBe(true);

    const fresh = await request(app).post(`/workspaces/${workspaceId}/invites`).set(auth(owner)).send({});
    const freshToken = fresh.body.url.split('/invite/')[1];
    const demo = await request(app).post('/auth/demo');
    const res = await request(app).post(`/invites/${freshToken}/accept`).set('Authorization', `Bearer ${demo.body.accessToken}`);
    expect(res.status).toBe(403);
    await prisma.workspace.deleteMany({ where: { id: demo.body.workspaceId } });
    await prisma.user.deleteMany({ where: { id: demo.body.user.id } });
  });

  it('members can leave, the owner cannot', async () => {
    expect((await request(app).delete(`/workspaces/${workspaceId}/members/${owner.id}`).set(auth(owner))).status).toBe(403);
    await addMember(owner, workspaceId, late, Role.MEMBER);
    expect((await request(app).delete(`/workspaces/${workspaceId}/members/${late.id}`).set(auth(late))).status).toBe(200);
  });

  it('records member events in the workspace activity feed', async () => {
    const feed = await request(app).get(`/workspaces/${workspaceId}/activity?limit=50`).set(auth(member));
    expect(feed.status).toBe(200);
    const actions = feed.body.activity.map((a: { action: string }) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['member.joined', 'member.role_changed', 'member.removed', 'member.left', 'project.created']));
  });

  it('transfers ownership, then only the new owner can delete the workspace', async () => {
    const transfer = await request(app).post(`/workspaces/${workspaceId}/transfer`).set(auth(owner)).send({ userId: member.id });
    expect(transfer.status).toBe(200);
    expect(transfer.body.workspace.ownerId).toBe(member.id);

    const oldOwnerDelete = await request(app).delete(`/workspaces/${workspaceId}`).set(auth(owner)).send({ confirmName: 'Invite Corp' });
    expect(oldOwnerDelete.status).toBe(403);

    const wrongName = await request(app).delete(`/workspaces/${workspaceId}`).set(auth(member)).send({ confirmName: 'nope' });
    expect(wrongName.status).toBe(400);

    const ok = await request(app).delete(`/workspaces/${workspaceId}`).set(auth(member)).send({ confirmName: 'Invite Corp' });
    expect(ok.status).toBe(200);
    expect(await prisma.workspace.findUnique({ where: { id: workspaceId } })).toBeNull();
  });

  it('deletes accounts by anonymising them, blocked while owning shared workspaces', async () => {
    const ws = await createWorkspace(owner, 'Shared');
    await addMember(owner, ws, late, Role.MEMBER);
    const blocked = await request(app).delete('/auth/me').set(auth(owner)).send({ confirm: 'DELETE' });
    expect(blocked.status).toBe(409);
    await prisma.workspace.delete({ where: { id: ws } });

    const solo = await createWorkspace(owner, 'Solo');
    const res = await request(app).delete('/auth/me').set(auth(owner)).send({ confirm: 'DELETE' });
    expect(res.status).toBe(200);
    const row = await prisma.user.findUnique({ where: { id: owner.id } });
    expect(row?.name).toBe('Deleted user');
    expect(row?.password).toBeNull();
    expect(await prisma.workspace.findUnique({ where: { id: solo } })).toBeNull();

    // The still-unexpired access token can't revive the account.
    expect((await request(app).get('/auth/me').set(auth(owner))).status).toBe(401);
    const revive = await request(app).post('/auth/change-password').set(auth(owner)).send({ newPassword: 'Revived-pass-1' });
    expect(revive.status).toBe(401);
  });
});
