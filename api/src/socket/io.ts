import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { TaskStatus } from '@prisma/client';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { verifyAccessToken } from '../services/token.service';

// ─── Event contracts ─────────────────────────────────────────────────────────

interface Base {
  projectId: string;
  workspaceId: string;
  actorId: string | null;
}

export interface TaskCreatedEvent extends Base {
  task: unknown;
}
export interface TaskUpdatedEvent extends Base {
  task: unknown;
}
export interface TaskMovedEvent extends Base {
  task: unknown;
  fromStatus: TaskStatus;
  toStatus: TaskStatus;
}
export interface TaskDeletedEvent extends Base {
  taskId: string;
}
export interface CommentEvent extends Base {
  taskId: string;
  comment: unknown;
}
export interface CommentDeletedEvent extends Base {
  taskId: string;
  commentId: string;
}
export interface ProjectEvent {
  workspaceId: string;
  project: unknown;
  actorId: string | null;
}
export interface ProjectDeletedEvent {
  workspaceId: string;
  projectId: string;
  actorId: string | null;
}
export interface FeedbackEvent {
  workspaceId: string;
  projectId: string;
  feedback: unknown;
}

export interface ServerToClientEvents {
  'task:created': (payload: TaskCreatedEvent) => void;
  'task:updated': (payload: TaskUpdatedEvent) => void;
  'task:moved': (payload: TaskMovedEvent) => void;
  'task:deleted': (payload: TaskDeletedEvent) => void;
  'comment:created': (payload: CommentEvent) => void;
  'comment:updated': (payload: CommentEvent) => void;
  'comment:deleted': (payload: CommentDeletedEvent) => void;
  'project:created': (payload: ProjectEvent) => void;
  'project:updated': (payload: ProjectEvent) => void;
  'project:deleted': (payload: ProjectDeletedEvent) => void;
  'feedback:created': (payload: FeedbackEvent) => void;
  'notification:new': (payload: { notification: unknown }) => void;
  'workspace:access_revoked': (payload: { workspaceId: string }) => void;
  'workspace:updated': (payload: { workspace: unknown }) => void;
  /** Members, roles or labels changed: clients refetch the workspace (and boards, which embed labels/assignees). */
  'workspace:changed': (payload: { workspaceId: string; scope: 'members' | 'labels' }) => void;
  /** Many tasks in a project changed at once (e.g. a column was renumbered): refetch the board. */
  'board:changed': (payload: { workspaceId: string; projectId: string }) => void;
  'session:expired': () => void;
}

export interface ClientToServerEvents {}
export interface InterServerEvents {}

export interface SocketData {
  user: { id: string; email: string };
  workspaceIds: string[];
}

export type AppSocketServer = SocketIOServer<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

// ─── Rooms ───────────────────────────────────────────────────────────────────

export const workspaceRoom = (workspaceId: string) => `workspace:${workspaceId}`;
export const userRoom = (userId: string) => `user:${userId}`;
export const sessionRoom = (sessionId: string) => `session:${sessionId}`;

// ─── Server lifecycle ────────────────────────────────────────────────────────

let ioInstance: AppSocketServer | null = null;
let pubClientInstance: Redis | null = null;
let subClientInstance: Redis | null = null;

function waitForRedisReady(client: Redis): Promise<void> {
  if (client.status === 'ready') return Promise.resolve();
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

function extractToken(socket: AppSocket): string | null {
  const authToken = socket.handshake.auth?.['token'];
  if (typeof authToken === 'string' && authToken.trim().length > 0) {
    return authToken.startsWith('Bearer ') ? authToken.slice(7).trim() : authToken.trim();
  }
  const header = socket.handshake.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) return header.slice(7).trim();
  return null;
}

export async function initSocketServer(httpServer: HttpServer): Promise<AppSocketServer> {
  if (ioInstance) return ioInstance;

  const io: AppSocketServer = new SocketIOServer(httpServer, {
    cors: { origin: env.allowedOrigins, credentials: true },
    transports: ['websocket', 'polling'],
  });

  if (env.REDIS_URL) {
    const pubClient = new Redis(env.REDIS_URL);
    const subClient = pubClient.duplicate();
    pubClient.on('error', (err) => logger.error({ err: err.message }, 'redis pub error'));
    subClient.on('error', (err) => logger.error({ err: err.message }, 'redis sub error'));
    await Promise.all([waitForRedisReady(pubClient), waitForRedisReady(subClient)]);
    io.adapter(createAdapter(pubClient, subClient));
    pubClientInstance = pubClient;
    subClientInstance = subClient;
    logger.info('socket.io using redis adapter (multi-instance fan-out enabled)');
  } else {
    logger.warn('REDIS_URL not set — socket.io running in single-instance mode');
  }

  // Handshake: verify JWT, then join the user, session and workspace rooms.
  io.use(async (socket, next) => {
    const token = extractToken(socket);
    if (!token) return next(new Error('Unauthorized: authentication token missing'));

    let payload: ReturnType<typeof verifyAccessToken>;
    try {
      payload = verifyAccessToken(token);
    } catch {
      return next(new Error('Unauthorized: invalid or expired token'));
    }
    try {
      const memberships = await prisma.workspaceMember.findMany({
        where: { userId: payload.userId },
        select: { workspaceId: true },
      });
      const workspaceIds = memberships.map((m) => m.workspaceId);
      socket.data.user = { id: payload.userId, email: payload.email };
      socket.data.workspaceIds = workspaceIds;

      const rooms = [userRoom(payload.userId), ...workspaceIds.map(workspaceRoom)];
      if (payload.sid) rooms.push(sessionRoom(payload.sid));
      await socket.join(rooms);

      // The socket is only as valid as the token it connected with: when the
      // access token expires, ask the client to reconnect with a fresh one.
      if (payload.exp) {
        const ms = payload.exp * 1000 - Date.now();
        const timer = setTimeout(() => {
          socket.emit('session:expired');
          socket.disconnect(true);
        }, Math.max(ms, 0));
        socket.once('disconnect', () => clearTimeout(timer));
      }

      return next();
    } catch (err) {
      // Not an auth problem (e.g. the database is briefly unavailable): don't make
      // the client throw away a perfectly good token.
      logger.error({ err }, 'socket handshake failed');
      return next(new Error('Temporarily unavailable'));
    }
  });

  io.on('connection', (socket) => {
    logger.debug({ socketId: socket.id, userId: socket.data.user.id }, 'socket connected');
  });

  ioInstance = io;
  return io;
}

export function getIO(): AppSocketServer | null {
  return ioInstance;
}

// ─── Emit helpers (no-ops when the socket server is not running, e.g. in REST tests) ──

export function emitToWorkspace<E extends keyof ServerToClientEvents>(
  workspaceId: string,
  event: E,
  ...args: Parameters<ServerToClientEvents[E]>
): void {
  ioInstance?.to(workspaceRoom(workspaceId)).emit(event, ...args);
}

export function emitToUser<E extends keyof ServerToClientEvents>(
  userId: string,
  event: E,
  ...args: Parameters<ServerToClientEvents[E]>
): void {
  ioInstance?.to(userRoom(userId)).emit(event, ...args);
}

export function joinUserToWorkspaceRoom(userId: string, workspaceId: string): void {
  ioInstance?.in(userRoom(userId)).socketsJoin(workspaceRoom(workspaceId));
}

/** Membership removed or workspace deleted: stop streaming that workspace to the user. */
export function removeUserFromWorkspaceRoom(userId: string, workspaceId: string): void {
  if (!ioInstance) return;
  ioInstance.to(userRoom(userId)).emit('workspace:access_revoked', { workspaceId });
  ioInstance.in(userRoom(userId)).socketsLeave(workspaceRoom(workspaceId));
}

export function closeWorkspaceRoom(workspaceId: string): void {
  if (!ioInstance) return;
  ioInstance.to(workspaceRoom(workspaceId)).emit('workspace:access_revoked', { workspaceId });
  ioInstance.in(workspaceRoom(workspaceId)).socketsLeave(workspaceRoom(workspaceId));
}

/** Logout: disconnect every socket opened by that login session. */
export function disconnectSession(sessionId: string): void {
  ioInstance?.in(sessionRoom(sessionId)).disconnectSockets(true);
}

export function disconnectUser(userId: string): void {
  ioInstance?.in(userRoom(userId)).disconnectSockets(true);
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
