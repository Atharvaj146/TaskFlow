import request from 'supertest';
import { Role } from '@prisma/client';
import app from '../app';
import { prisma } from '../lib/prisma';

describe('Project Endpoints Integration Tests', () => {
  const timestamp = Date.now();

  const adminUser = {
    email: `proj_admin_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'Project Admin',
  };

  const memberUser = {
    email: `proj_member_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'Project Member',
  };

  const viewerUser = {
    email: `proj_viewer_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'Project Viewer',
  };

  const outsiderUser = {
    email: `proj_outsider_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'Project Outsider',
  };

  let adminToken = '';
  let memberToken = '';
  let viewerToken = '';
  let outsiderToken = '';

  let workspaceAId = '';
  let workspaceBId = '';
  let projectId = '';

  beforeAll(async () => {
    const [resAdmin, resMember, resViewer, resOutsider] = await Promise.all([
      request(app).post('/auth/register').send(adminUser),
      request(app).post('/auth/register').send(memberUser),
      request(app).post('/auth/register').send(viewerUser),
      request(app).post('/auth/register').send(outsiderUser),
    ]);

    adminToken = resAdmin.body.accessToken;
    memberToken = resMember.body.accessToken;
    viewerToken = resViewer.body.accessToken;
    outsiderToken = resOutsider.body.accessToken;

    const wsARes = await request(app)
      .post('/workspaces')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Proj WS A', slug: `proj-ws-a-${timestamp}` });
    workspaceAId = wsARes.body.workspace.id;

    const wsBRes = await request(app)
      .post('/workspaces')
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({ name: 'Proj WS B', slug: `proj-ws-b-${timestamp}` });
    workspaceBId = wsBRes.body.workspace.id;

    await request(app)
      .post(`/workspaces/${workspaceAId}/invite`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: memberUser.email, role: Role.MEMBER });

    await request(app)
      .post(`/workspaces/${workspaceAId}/invite`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: viewerUser.email, role: Role.VIEWER });
  });

  afterAll(async () => {
    await prisma.workspace.deleteMany({
      where: { id: { in: [workspaceAId, workspaceBId] } },
    });
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [adminUser.email, memberUser.email, viewerUser.email, outsiderUser.email],
        },
      },
    });
    await prisma.$disconnect();
  });

  it('allows ADMIN and MEMBER to create projects and forbids VIEWER (403)', async () => {
    const viewerRes = await request(app)
      .post(`/workspaces/${workspaceAId}/projects`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ name: 'Blocked Project' });

    expect(viewerRes.status).toBe(403);

    const memberRes = await request(app)
      .post(`/workspaces/${workspaceAId}/projects`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ name: 'Core Platform', description: 'Main product roadmap' });

    expect(memberRes.status).toBe(201);
    expect(memberRes.body.project.name).toBe('Core Platform');
    expect(memberRes.body.project.workspaceId).toBe(workspaceAId);
    projectId = memberRes.body.project.id;
  });

  it('allows VIEWER to list and read projects in their workspace', async () => {
    const listRes = await request(app)
      .get(`/workspaces/${workspaceAId}/projects`)
      .set('Authorization', `Bearer ${viewerToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.projects).toHaveLength(1);
    expect(listRes.body.projects[0].id).toBe(projectId);

    const getRes = await request(app)
      .get(`/workspaces/${workspaceAId}/projects/${projectId}`)
      .set('Authorization', `Bearer ${viewerToken}`);

    expect(getRes.status).toBe(200);
    expect(getRes.body.project.id).toBe(projectId);
  });

  it('blocks users from another workspace (403) and scopes project IDs to workspace (404)', async () => {
    const outsiderRes = await request(app)
      .get(`/workspaces/${workspaceAId}/projects/${projectId}`)
      .set('Authorization', `Bearer ${outsiderToken}`);

    expect(outsiderRes.status).toBe(403);

    // Outsider querying their own workspace B with Workspace A's projectId gets 404
    const crossScopeRes = await request(app)
      .get(`/workspaces/${workspaceBId}/projects/${projectId}`)
      .set('Authorization', `Bearer ${outsiderToken}`);

    expect(crossScopeRes.status).toBe(404);
  });

  it('allows updating and deleting a project for ADMIN/MEMBER while blocking VIEWER', async () => {
    const viewerPatch = await request(app)
      .patch(`/workspaces/${workspaceAId}/projects/${projectId}`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ name: 'Hacked' });

    expect(viewerPatch.status).toBe(403);

    const patchRes = await request(app)
      .patch(`/workspaces/${workspaceAId}/projects/${projectId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Core Platform v2' });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.project.name).toBe('Core Platform v2');

    const viewerDelete = await request(app)
      .delete(`/workspaces/${workspaceAId}/projects/${projectId}`)
      .set('Authorization', `Bearer ${viewerToken}`);

    expect(viewerDelete.status).toBe(403);

    const deleteRes = await request(app)
      .delete(`/workspaces/${workspaceAId}/projects/${projectId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(deleteRes.status).toBe(200);
  });
});
