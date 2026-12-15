import request from 'supertest';
import { Role } from '@prisma/client';
import app from '../app';
import { prisma } from '../lib/prisma';

describe('Workspace Endpoints & RBAC Middleware Integration Tests', () => {
  const timestamp = Date.now();

  // User A (will own Workspace A)
  const userA = {
    email: `usera_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'User A',
  };

  // User B (will own Workspace B)
  const userB = {
    email: `userb_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'User B',
  };

  // User C (will be invited as VIEWER to Workspace A)
  const userC = {
    email: `userc_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'User C',
  };

  let tokenA = '';
  let tokenB = '';
  let tokenC = '';

  let workspaceIdA = '';
  let workspaceIdB = '';

  beforeAll(async () => {
    // 1. Register User A
    const resA = await request(app).post('/auth/register').send(userA);
    tokenA = resA.body.accessToken;

    // 2. Register User B
    const resB = await request(app).post('/auth/register').send(userB);
    tokenB = resB.body.accessToken;

    // 3. Register User C
    const resC = await request(app).post('/auth/register').send(userC);
    tokenC = resC.body.accessToken;

    // 4. Create Workspace A by User A (User A becomes ADMIN)
    const wsResA = await request(app)
      .post('/workspaces')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Workspace Alpha',
        slug: `workspace-alpha-${timestamp}`,
      });
    workspaceIdA = wsResA.body.workspace.id;

    // 5. Create Workspace B by User B (User B becomes ADMIN)
    const wsResB = await request(app)
      .post('/workspaces')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        name: 'Workspace Beta',
        slug: `workspace-beta-${timestamp}`,
      });
    workspaceIdB = wsResB.body.workspace.id;

    // 6. User A (ADMIN) invites User C to Workspace A with role VIEWER
    const inviteRes = await request(app)
      .post(`/workspaces/${workspaceIdA}/invite`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        email: userC.email,
        role: Role.VIEWER,
      });
    expect(inviteRes.status).toBe(201);
  });

  afterAll(async () => {
    // Clean up created workspaces and users
    await prisma.workspace.deleteMany({
      where: {
        slug: { in: [`workspace-alpha-${timestamp}`, `workspace-beta-${timestamp}`] },
      },
    });
    await prisma.user.deleteMany({
      where: {
        email: { in: [userA.email, userB.email, userC.email] },
      },
    });
    await prisma.$disconnect();
  });

  describe('Core Workspace Functionality', () => {
    it('should list workspaces that the authenticated user belongs to', async () => {
      const res = await request(app)
        .get('/workspaces')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.workspaces)).toBe(true);
      const found = res.body.workspaces.find((w: any) => w.id === workspaceIdA);
      expect(found).toBeDefined();
      expect(found.members[0].role).toBe(Role.ADMIN);
    });

    it('should allow members (ADMIN, MEMBER, VIEWER) to read workspace details', async () => {
      // User C is VIEWER in Workspace A -> reading is allowed
      const res = await request(app)
        .get(`/workspaces/${workspaceIdA}`)
        .set('Authorization', `Bearer ${tokenC}`);

      expect(res.status).toBe(200);
      expect(res.body.workspace.id).toBe(workspaceIdA);
    });
  });

  describe('RBAC & Workspace Isolation Requirements', () => {
    /**
     * Requirement 1:
     * A VIEWER gets 403 Forbidden when trying to modify resources
     */
    it('Requirement 1: A VIEWER gets 403 Forbidden when trying to modify resources (e.g. invite members)', async () => {
      const newUserEmail = `newuser_${timestamp}@example.com`;

      const res = await request(app)
        .post(`/workspaces/${workspaceIdA}/invite`)
        .set('Authorization', `Bearer ${tokenC}`) // User C is VIEWER
        .send({
          email: newUserEmail,
          role: Role.MEMBER,
        });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Access denied: insufficient permissions');
    });

    /**
     * Requirement 2:
     * A user in Workspace A gets 403 Forbidden when querying Workspace B
     */
    it('Requirement 2: A user in Workspace A gets 403 Forbidden when querying Workspace B', async () => {
      // User A (member of Workspace A only) queries Workspace B
      const res = await request(app)
        .get(`/workspaces/${workspaceIdB}`)
        .set('Authorization', `Bearer ${tokenA}`); // User A is NOT in Workspace B

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Access denied: not a member of this workspace');
    });

    it('A user in Workspace A gets 403 Forbidden when trying to invite to Workspace B', async () => {
      // User A attempts to invite someone into Workspace B
      const res = await request(app)
        .post(`/workspaces/${workspaceIdB}/invite`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          email: userC.email,
          role: Role.MEMBER,
        });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Access denied: not a member of this workspace');
    });

    it('allows ADMIN to rename workspace and blocks VIEWER/outsider with 403', async () => {
      const viewerRes = await request(app)
        .patch(`/workspaces/${workspaceIdA}`)
        .set('Authorization', `Bearer ${tokenC}`)
        .send({ name: 'Viewer Rename Attempt' });
      expect(viewerRes.status).toBe(403);

      const outsiderRes = await request(app)
        .patch(`/workspaces/${workspaceIdA}`)
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ name: 'Outsider Rename Attempt' });
      expect(outsiderRes.status).toBe(403);

      const adminRes = await request(app)
        .patch(`/workspaces/${workspaceIdA}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: 'Workspace Alpha Renamed' });
      expect(adminRes.status).toBe(200);
      expect(adminRes.body.workspace.name).toBe('Workspace Alpha Renamed');
    });
  });
});
