import request from 'supertest';
import app from '../app';
import { prisma } from '../lib/prisma';
import { purgeDemoAccounts } from '../services/demo.service';

describe('Demo sandbox', () => {
  let userId = '';
  let workspaceId = '';

  afterAll(async () => {
    await prisma.workspace.deleteMany({ where: { id: workspaceId } });
    await prisma.user.deleteMany({ where: { isDemo: true, email: { contains: '@demo.taskflow.dev' }, createdAt: { gte: new Date(Date.now() - 600_000) } } });
    await prisma.$disconnect();
  });

  it('creates a private, fully-seeded sandbox in one request', async () => {
    const res = await request(app).post('/auth/demo');
    expect(res.status).toBe(201);
    expect(res.body.user.isDemo).toBe(true);
    userId = res.body.user.id;
    workspaceId = res.body.workspaceId;

    const ws = await request(app).get(`/workspaces/${workspaceId}`).set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(ws.body.workspace.members).toHaveLength(4);

    const projects = await request(app).get(`/workspaces/${workspaceId}/projects`).set('Authorization', `Bearer ${res.body.accessToken}`);
    const app_ = projects.body.projects.find((p: { key: string }) => p.key === 'APP');
    expect(app_._count.tasks).toBeGreaterThan(10);

    const insights = await request(app)
      .get(`/workspaces/${workspaceId}/projects/${app_.id}/insights?days=30`)
      .set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(insights.body.cycleTime.samples).toBeGreaterThan(3);
    expect(insights.body.flow.at(0).DONE).toBeLessThan(insights.body.flow.at(-1).DONE);

    const roadmap = await request(app).get(`/public/roadmaps/${app_.publicSlug}`);
    expect(roadmap.status).toBe(200);
  });

  it('purges sandboxes after they expire', async () => {
    await prisma.user.update({ where: { id: userId }, data: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } });
    await purgeDemoAccounts(24);
    expect(await prisma.user.findUnique({ where: { id: userId } })).toBeNull();
    expect(await prisma.workspace.findUnique({ where: { id: workspaceId } })).toBeNull();
  });
});
