import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { TaskStatus } from '@prisma/client';
import { verifyAccessToken } from '../utils/jwt';
import { prisma } from '../lib/prisma';

export interface TaskCreatedEvent {
  task: unknown;
  projectId: string;
  workspaceId: string;
  actorId: string;
}

export interface TaskMovedEvent {
  task: unknown;
  fromStatus: TaskStatus;
  toStatus: TaskStatus;
  projectId: string;
  workspaceId: string;
  actorId: string;
}

export interface TaskUpdatedEvent {
  task: unknown;
  projectId: string;
  workspaceId: string;
  actorId: string;
}

export interface TaskDeletedEvent {
  taskId: string;
  projectId: string;
  workspaceId: string;
  actorId: string;
}

export interface ServerToClientEvents {
  'task:created': (payload: TaskCreatedEvent) => void;
  'task:updated': (payload: TaskUpdatedEvent) => void;
  'task:moved': (payload: TaskMovedEvent) => void;
  'task:deleted': (payload: TaskDeletedEvent) => void;
}

export interface ClientToServerEvents {}

export interface InterServerEvents {}

export interface SocketData {
  user: {
    id: string;
    email: string;
  };
  workspaceIds: string[];
}

export type AppSocketServer = SocketIOServer<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

let ioInstance: AppSocketServer | null = null;
let pubClientInstance: Redis | null = null;
let subClientInstance: Redis | null = null;

function waitForRedisReady(client: Redis): Promise<void> {
  if (client.status === 'ready') {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      client.off('ready', onReady);
      client.off('error', onError);
    };
    client.once('ready', onReady);
    client.once('error', onError);
  });
}

function extractToken(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.['token'];
  if (typeof authToken === 'string' && authToken.trim().length > 0) {
    return authToken.startsWith('Bearer ') ? authToken.slice(7).trim() : authToken.trim();
  }

  const header = socket.handshake.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }

  return null;
}

export function workspaceRoom(workspaceId: string): string {
  return `workspace:${workspaceId}`;
}

export function userRoom(userId: string): string {
  return `user:${userId}`;
}

export async function initSocketServer(httpServer: HttpServer): Promise<AppSocketServer> {
  if (ioInstance) {
    return ioInstance;
  }

  const allowedOrigins = (process.env['ALLOWED_ORIGINS'] ?? 'http://localhost:3000').split(',');
  const redisUrl = process.env['REDIS_URL'] ?? 'redis://localhost:6379';

  const io: AppSocketServer = new SocketIOServer(httpServer, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  const pubClient = new Redis(redisUrl);
  const subClient = pubClient.duplicate();

  pubClient.on('error', (err) => {
    console.error('Redis pubClient error:', err.message);
  });
  subClient.on('error', (err) => {
    console.error('Redis subClient error:', err.message);
  });

  await Promise.all([waitForRedisReady(pubClient), waitForRedisReady(subClient)]);
  io.adapter(createAdapter(pubClient, subClient));

  // Handshake JWT authentication & automatic workspace room joining
  io.use(async (socket, next) => {
    const token = extractToken(socket);
    if (!token) {
      return next(new Error('Unauthorized: authentication token missing'));
    }

    try {
      const payload = verifyAccessToken(token);
      const memberships = await prisma.workspaceMember.findMany({
        where: { userId: payload.userId },
        select: { workspaceId: true },
      });

      const workspaceIds = memberships.map((m) => m.workspaceId);
      socket.data.user = {
        id: payload.userId,
        email: payload.email,
      };
      socket.data.workspaceIds = workspaceIds;

      const rooms = [userRoom(payload.userId), ...workspaceIds.map(workspaceRoom)];
      await socket.join(rooms);

      return next();
    } catch (_err) {
      return next(new Error('Unauthorized: invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    if (process.env['NODE_ENV'] !== 'test') {
      console.log(
        `🔌 Socket connected: ${socket.id} (user=${socket.data.user.id}, workspaces=${socket.data.workspaceIds.length})`
      );
    }
  });

  ioInstance = io;
  pubClientInstance = pubClient;
  subClientInstance = subClient;

  return io;
}

export function getIO(): AppSocketServer | null {
  return ioInstance;
}

export function emitToWorkspace<E extends keyof ServerToClientEvents>(
  workspaceId: string,
  event: E,
  ...args: Parameters<ServerToClientEvents[E]>
): void {
  if (!ioInstance) return;
  ioInstance.to(workspaceRoom(workspaceId)).emit(event, ...args);
}

export function joinUserToWorkspaceRoom(userId: string, workspaceId: string): void {
  if (!ioInstance) return;
  ioInstance.in(userRoom(userId)).socketsJoin(workspaceRoom(workspaceId));
}

export async function closeSocketServer(): Promise<void> {
  if (ioInstance) {
    await ioInstance.close();
    ioInstance = null;
  }
  if (subClientInstance) {
    await subClientInstance.quit().catch(() => subClientInstance?.disconnect());
    subClientInstance = null;
  }
  if (pubClientInstance) {
    await pubClientInstance.quit().catch(() => pubClientInstance?.disconnect());
    pubClientInstance = null;
  }
}
