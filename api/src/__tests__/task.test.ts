import request from 'supertest';
import { Priority, Role, TaskStatus } from '@prisma/client';
import app from '../app';
import { prisma } from '../lib/prisma';

describe('Task Endpoints, Transactional ActivityLog, Filtering & Pagination Tests', () => {
  const timestamp = Date.now();

  const adminUser = {
    email: `task_admin_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'Task Admin',
  };

  const memberUser = {
    email: `task_member_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'Task Member',
  };

  const viewerUser = {
    email: `task_viewer_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'Task Viewer',
  };

  const outsiderUser = {
    email: `task_outsider_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'Task Outsider',
  };

  let adminToken = '';
  let memberToken = '';
  let viewerToken = '';
  let outsiderToken = '';

  let adminId = '';
  let memberId = '';
  let outsiderId = '';

  let workspaceId = '';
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

    adminId = resAdmin.body.user.id;
    memberId = resMember.body.user.id;
    outsiderId = resOutsider.body.user.id;

    const wsRes = await request(app)
      .post('/workspaces')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Task WS', slug: `task-ws-${timestamp}` });
    workspaceId = wsRes.body.workspace.id;

    await request(app)
      .post(`/workspaces/${workspaceId}/invite`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: memberUser.email, role: Role.MEMBER });

    await request(app)
      .post(`/workspaces/${workspaceId}/invite`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: viewerUser.email, role: Role.VIEWER });

    const projRes = await request(app)
      .post(`/workspaces/${workspaceId}/projects`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Backend API', description: 'Project for task testing' });
    projectId = projRes.body.project.id;
  });

  afterAll(async () => {
    await prisma.workspace.deleteMany({
      where: { id: workspaceId },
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

  describe('Transactional ActivityLog & GET /tasks/:taskId/activity', () => {
    let trackedTaskId = '';

    it('records task.created inside $transaction when creating a task', async () => {
      const res = await request(app)
        .post(`/workspaces/${workspaceId}/projects/${projectId}/tasks`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({
          title: 'Implement OAuth login',
          description: 'Add GitHub and Google OAuth flows',
          priority: Priority.HIGH,
          assigneeId: memberId,
        });

      expect(res.status).toBe(201);
      trackedTaskId = res.body.task.id;
      expect(res.body.task.status).toBe(TaskStatus.TODO);
      expect(res.body.task.priority).toBe(Priority.HIGH);

      const activityRes = await request(app)
        .get(`/tasks/${trackedTaskId}/activity`)
        .set('Authorization', `Bearer ${viewerToken}`);

      expect(activityRes.status).toBe(200);
      expect(activityRes.body.activity).toHaveLength(1);
      expect(activityRes.body.activity[0]).toMatchObject({
        action: 'task.created',
        entityType: 'Task',
        entityId: trackedTaskId,
        userId: memberId,
      });
      expect(activityRes.body.activity[0].metadata).toMatchObject({
        title: 'Implement OAuth login',
        status: TaskStatus.TODO,
        priority: Priority.HIGH,
      });
    });

    it('records task.status_changed and task.updated on PATCH inside $transaction', async () => {
      // 1. Change status only
      const statusRes = await request(app)
        .patch(`/workspaces/${workspaceId}/projects/${projectId}/tasks/${trackedTaskId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: TaskStatus.IN_PROGRESS });

      expect(statusRes.status).toBe(200);
      expect(statusRes.body.task.status).toBe(TaskStatus.IN_PROGRESS);

      // 2. Edit title and priority without status change
      const editRes = await request(app)
        .patch(`/workspaces/${workspaceId}/projects/${projectId}/tasks/${trackedTaskId}`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({
          title: 'Implement OAuth2 + PKCE login',
          priority: Priority.URGENT,
        });

      expect(editRes.status).toBe(200);

      // 3. Change both status and assignee in a single PATCH
      const comboRes = await request(app)
        .patch(`/workspaces/${workspaceId}/projects/${projectId}/tasks/${trackedTaskId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: TaskStatus.DONE,
          assigneeId: adminId,
        });

      expect(comboRes.status).toBe(200);

      const activityRes = await request(app)
        .get(`/tasks/${trackedTaskId}/activity`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(activityRes.status).toBe(200);
      const actions = activityRes.body.activity.map((entry: any) => entry.action);
      expect(actions).toEqual([
        'task.created',
        'task.status_changed',
        'task.updated',
        'task.status_changed',
        'task.updated',
      ]);

      expect(activityRes.body.activity[1].metadata).toEqual({
        from: TaskStatus.TODO,
        to: TaskStatus.IN_PROGRESS,
      });
      expect(activityRes.body.activity[2].metadata).toEqual({
        changes: {
          title: {
            from: 'Implement OAuth login',
            to: 'Implement OAuth2 + PKCE login',
          },
          priority: {
            from: Priority.HIGH,
            to: Priority.URGENT,
          },
        },
      });
      expect(activityRes.body.activity[3].metadata).toEqual({
        from: TaskStatus.IN_PROGRESS,
        to: TaskStatus.DONE,
      });
    });

    it('rolls back task creation if ActivityLog creation fails inside $transaction', async () => {
      const realTransaction = prisma.$transaction.bind(prisma);
      const spy = jest.spyOn(prisma, '$transaction').mockImplementationOnce(((fn: any) => {
        return realTransaction(async (tx: any) => {
          const wrappedTx = {
            ...tx,
            activityLog: {
              ...tx.activityLog,
              create: jest.fn().mockRejectedValueOnce(new Error('Simulated ActivityLog failure')),
            },
          };
          return fn(wrappedTx);
        });
      }) as any);

      try {
        const res = await request(app)
          .post(`/workspaces/${workspaceId}/projects/${projectId}/tasks`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            title: 'Rollback Test Task',
            priority: Priority.LOW,
          });

        expect(res.status).toBe(500);

        const persisted = await prisma.task.findMany({
          where: { projectId, title: 'Rollback Test Task' },
        });
        expect(persisted).toHaveLength(0);
      } finally {
        spy.mockRestore();
      }
    });

    it('forbids outsiders from viewing GET /tasks/:taskId/activity (403)', async () => {
      const res = await request(app)
        .get(`/tasks/${trackedTaskId}/activity`)
        .set('Authorization', `Bearer ${outsiderToken}`);

      expect(res.status).toBe(403);
    });

    it('records task.deleted inside $transaction and preserves audit trail after task deletion', async () => {
      const delRes = await request(app)
        .delete(`/workspaces/${workspaceId}/projects/${projectId}/tasks/${trackedTaskId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(delRes.status).toBe(200);

      const activityRes = await request(app)
        .get(`/tasks/${trackedTaskId}/activity`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(activityRes.status).toBe(200);
      const lastEntry = activityRes.body.activity[activityRes.body.activity.length - 1];
      expect(lastEntry.action).toBe('task.deleted');
      expect(lastEntry.entityId).toBe(trackedTaskId);
    });
  });

  describe('Filtering, Cursor Pagination & RBAC', () => {
    const seededTaskIds: string[] = [];

    beforeAll(async () => {
      const seedInputs = [
        {
          title: 'Setup PostgreSQL replication',
          description: 'Configure primary and read replica',
          status: TaskStatus.TODO,
          priority: Priority.HIGH,
          assigneeId: memberId,
        },
        {
          title: 'Design billing invoice PDF',
          description: 'Generate PDF invoices with Stripe data',
          status: TaskStatus.IN_PROGRESS,
          priority: Priority.MEDIUM,
          assigneeId: adminId,
        },
        {
          title: 'Fix PostgreSQL connection pool leak',
          description: 'Ensure Prisma client disconnects gracefully',
          status: TaskStatus.IN_REVIEW,
          priority: Priority.URGENT,
          assigneeId: memberId,
        },
        {
          title: 'Write onboarding docs',
          description: 'Document local Docker setup',
          status: TaskStatus.DONE,
          priority: Priority.LOW,
          assigneeId: null,
        },
        {
          title: 'Audit PostgreSQL slow queries',
          description: 'Check composite indexes on tasks table',
          status: TaskStatus.TODO,
          priority: Priority.URGENT,
          assigneeId: adminId,
        },
      ];

      for (const input of seedInputs) {
        const res = await request(app)
          .post(`/workspaces/${workspaceId}/projects/${projectId}/tasks`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send(input);
        expect(res.status).toBe(201);
        seededTaskIds.push(res.body.task.id);
      }
    });

    it('filters tasks by status, priority, assigneeId, search query, and combinations', async () => {
      // Filter by status=TODO
      const todoRes = await request(app)
        .get(`/workspaces/${workspaceId}/projects/${projectId}/tasks?status=TODO`)
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(todoRes.status).toBe(200);
      expect(todoRes.body.tasks).toHaveLength(2);
      expect(todoRes.body.tasks.every((t: any) => t.status === TaskStatus.TODO)).toBe(true);

      // Filter by priority=URGENT
      const urgentRes = await request(app)
        .get(`/workspaces/${workspaceId}/projects/${projectId}/tasks?priority=URGENT`)
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(urgentRes.status).toBe(200);
      expect(urgentRes.body.tasks).toHaveLength(2);

      // Filter by assigneeId=memberId
      const assigneeRes = await request(app)
        .get(`/workspaces/${workspaceId}/projects/${projectId}/tasks?assigneeId=${memberId}`)
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(assigneeRes.status).toBe(200);
      expect(assigneeRes.body.tasks).toHaveLength(2);

      // Filter by assigneeId=unassigned
      const unassignedRes = await request(app)
        .get(`/workspaces/${workspaceId}/projects/${projectId}/tasks?assigneeId=unassigned`)
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(unassignedRes.status).toBe(200);
      expect(unassignedRes.body.tasks).toHaveLength(1);
      expect(unassignedRes.body.tasks[0].title).toBe('Write onboarding docs');

      // Case-insensitive search across title & description
      const searchRes = await request(app)
        .get(`/workspaces/${workspaceId}/projects/${projectId}/tasks?search=postgresql`)
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.tasks).toHaveLength(3);

      // Combined filter: status=TODO + priority=URGENT + search=postgresql
      const combinedRes = await request(app)
        .get(
          `/workspaces/${workspaceId}/projects/${projectId}/tasks?status=TODO&priority=URGENT&search=postgresql`
        )
        .set('Authorization', `Bearer ${viewerToken}`);
      expect(combinedRes.status).toBe(200);
      expect(combinedRes.body.tasks).toHaveLength(1);
      expect(combinedRes.body.tasks[0].title).toBe('Audit PostgreSQL slow queries');
    });

    it('supports deterministic cursor-based pagination without duplicates or gaps', async () => {
      const collectedIds: string[] = [];

      // Page 1 (limit=2)
      const page1 = await request(app)
        .get(`/workspaces/${workspaceId}/projects/${projectId}/tasks?limit=2`)
        .set('Authorization', `Bearer ${viewerToken}`);

      expect(page1.status).toBe(200);
      expect(page1.body.tasks).toHaveLength(2);
      expect(page1.body.pagination.hasMore).toBe(true);
      expect(page1.body.pagination.nextCursor).toBe(page1.body.tasks[1].id);
      collectedIds.push(...page1.body.tasks.map((t: any) => t.id));

      // Page 2 (limit=2, using cursor from page 1)
      const page2 = await request(app)
        .get(
          `/workspaces/${workspaceId}/projects/${projectId}/tasks?limit=2&cursor=${page1.body.pagination.nextCursor}`
        )
        .set('Authorization', `Bearer ${viewerToken}`);

      expect(page2.status).toBe(200);
      expect(page2.body.tasks).toHaveLength(2);
      expect(page2.body.pagination.hasMore).toBe(true);
      collectedIds.push(...page2.body.tasks.map((t: any) => t.id));

      // Page 3 (final 1 item)
      const page3 = await request(app)
        .get(
          `/workspaces/${workspaceId}/projects/${projectId}/tasks?limit=2&cursor=${page2.body.pagination.nextCursor}`
        )
        .set('Authorization', `Bearer ${viewerToken}`);

      expect(page3.status).toBe(200);
      expect(page3.body.tasks).toHaveLength(1);
      expect(page3.body.pagination.hasMore).toBe(false);
      expect(page3.body.pagination.nextCursor).toBeNull();
      collectedIds.push(...page3.body.tasks.map((t: any) => t.id));

      // Verify all 5 seeded tasks were returned once with zero duplicates
      expect(new Set(collectedIds).size).toBe(5);
      expect(collectedIds.sort()).toEqual([...seededTaskIds].sort());
    });

    it('enforces VIEWER 403 on task mutations and rejects non-member assignees', async () => {
      const viewerCreate = await request(app)
        .post(`/workspaces/${workspaceId}/projects/${projectId}/tasks`)
        .set('Authorization', `Bearer ${viewerToken}`)
        .send({ title: 'Should fail' });
      expect(viewerCreate.status).toBe(403);

      const viewerPatch = await request(app)
        .patch(`/workspaces/${workspaceId}/projects/${projectId}/tasks/${seededTaskIds[0]}`)
        .set('Authorization', `Bearer ${viewerToken}`)
        .send({ status: TaskStatus.DONE });
      expect(viewerPatch.status).toBe(403);

      const badAssignee = await request(app)
        .post(`/workspaces/${workspaceId}/projects/${projectId}/tasks`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Bad assignee', assigneeId: outsiderId });
      expect(badAssignee.status).toBe(400);
    });
  });
});
