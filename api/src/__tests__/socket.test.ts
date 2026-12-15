import http from 'http';
import { AddressInfo } from 'net';
import request from 'supertest';
import { io as ioc, Socket as ClientSocket } from 'socket.io-client';
import { Priority, TaskStatus } from '@prisma/client';
import app from '../app';
import { prisma } from '../lib/prisma';
import { closeSocketServer, initSocketServer } from '../socket/io';

function connectClient(url: string, token?: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const client = ioc(url, {
      auth: token ? { token } : undefined,
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    });

    const onConnect = () => {
      cleanup();
      resolve(client);
    };
    const onError = (err: Error) => {
      cleanup();
      client.disconnect();
      reject(err);
    };
    const cleanup = () => {
      client.off('connect', onConnect);
      client.off('connect_error', onError);
    };

    client.once('connect', onConnect);
    client.once('connect_error', onError);
  });
}

function waitForEvent<T>(client: ClientSocket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off(event, handler);
      reject(new Error(`Timed out waiting for socket event "${event}"`));
    }, timeoutMs);

    const handler = (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    };

    client.once(event, handler);
  });
}

describe('Socket.IO + Redis Adapter Integration Tests', () => {
  const timestamp = Date.now();
  const userA = {
    email: `sock_a_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'Socket User A',
  };
  const userB = {
    email: `sock_b_${timestamp}@example.com`,
    password: 'Password123!',
    name: 'Socket User B',
  };

  let httpServer: http.Server;
  let serverUrl = '';

  let tokenA = '';
  let tokenB = '';
  let workspaceAId = '';
  let workspaceBId = '';
  let projectAId = '';

  beforeAll(async () => {
    httpServer = http.createServer(app);
    await initSocketServer(httpServer);

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address() as AddressInfo;
        serverUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const [resA, resB] = await Promise.all([
      request(app).post('/auth/register').send(userA),
      request(app).post('/auth/register').send(userB),
    ]);
    tokenA = resA.body.accessToken;
    tokenB = resB.body.accessToken;

    const wsARes = await request(app)
      .post('/workspaces')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Socket WS A', slug: `sock-ws-a-${timestamp}` });
    workspaceAId = wsARes.body.workspace.id;

    const wsBRes = await request(app)
      .post('/workspaces')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Socket WS B', slug: `sock-ws-b-${timestamp}` });
    workspaceBId = wsBRes.body.workspace.id;

    const projRes = await request(app)
      .post(`/workspaces/${workspaceAId}/projects`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Realtime Project' });
    projectAId = projRes.body.project.id;
  });

  afterAll(async () => {
    await closeSocketServer();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));

    await prisma.workspace.deleteMany({
      where: { id: { in: [workspaceAId, workspaceBId] } },
    });
    await prisma.user.deleteMany({
      where: { email: { in: [userA.email, userB.email] } },
    });
    await prisma.$disconnect();
  });

  it('rejects WebSocket handshakes without a valid JWT', async () => {
    await expect(connectClient(serverUrl)).rejects.toThrow(/Unauthorized/i);
    await expect(connectClient(serverUrl, 'invalid.jwt.token')).rejects.toThrow(/Unauthorized/i);
  });

  it('auto-joins workspace rooms and emits task:created, task:moved, task:updated, and task:deleted with workspace isolation', async () => {
    const clientA = await connectClient(serverUrl, tokenA);
    const clientB = await connectClient(serverUrl, tokenB);

    const bEvents: string[] = [];
    clientB.on('task:created', () => bEvents.push('task:created'));
    clientB.on('task:moved', () => bEvents.push('task:moved'));
    clientB.on('task:updated', () => bEvents.push('task:updated'));
    clientB.on('task:deleted', () => bEvents.push('task:deleted'));

    try {
      // 1. task:created
      const createdPromise = waitForEvent<any>(clientA, 'task:created');
      const createRes = await request(app)
        .post(`/workspaces/${workspaceAId}/projects/${projectAId}/tasks`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ title: 'Realtime Card', priority: Priority.HIGH });
      expect(createRes.status).toBe(201);

      const createdEvt = await createdPromise;
      expect(createdEvt.workspaceId).toBe(workspaceAId);
      expect(createdEvt.projectId).toBe(projectAId);
      expect(createdEvt.task.title).toBe('Realtime Card');
      const taskId = createdEvt.task.id as string;

      // 2. task:moved (status change)
      const movedPromise = waitForEvent<any>(clientA, 'task:moved');
      const moveRes = await request(app)
        .patch(`/workspaces/${workspaceAId}/projects/${projectAId}/tasks/${taskId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ status: TaskStatus.IN_PROGRESS });
      expect(moveRes.status).toBe(200);

      const movedEvt = await movedPromise;
      expect(movedEvt.fromStatus).toBe(TaskStatus.TODO);
      expect(movedEvt.toStatus).toBe(TaskStatus.IN_PROGRESS);
      expect(movedEvt.task.id).toBe(taskId);

      // 3. task:updated (field edit)
      const updatedPromise = waitForEvent<any>(clientA, 'task:updated');
      const updateRes = await request(app)
        .patch(`/workspaces/${workspaceAId}/projects/${projectAId}/tasks/${taskId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ title: 'Realtime Card v2' });
      expect(updateRes.status).toBe(200);

      const updatedEvt = await updatedPromise;
      expect(updatedEvt.task.title).toBe('Realtime Card v2');

      // 4. task:deleted
      const deletedPromise = waitForEvent<any>(clientA, 'task:deleted');
      const deleteRes = await request(app)
        .delete(`/workspaces/${workspaceAId}/projects/${projectAId}/tasks/${taskId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(deleteRes.status).toBe(200);

      const deletedEvt = await deletedPromise;
      expect(deletedEvt.taskId).toBe(taskId);
      expect(deletedEvt.workspaceId).toBe(workspaceAId);

      // Allow brief flush window to verify User B (Workspace B) never received Workspace A events
      await new Promise((r) => setTimeout(r, 200));
      expect(bEvents).toEqual([]);
    } finally {
      clientA.disconnect();
      clientB.disconnect();
    }
  });
});
