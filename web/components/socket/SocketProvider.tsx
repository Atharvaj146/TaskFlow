'use client';

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '@/components/auth/AuthProvider';
import { refreshAccessToken } from '@/lib/api';
import { Task, TaskStatus } from '@/types';

export interface TaskCreatedPayload {
  task: Task;
  projectId: string;
  workspaceId: string;
  actorId: string;
}

export interface TaskUpdatedPayload {
  task: Task;
  projectId: string;
  workspaceId: string;
  actorId: string;
}

export interface TaskMovedPayload {
  task: Task;
  fromStatus: TaskStatus;
  toStatus: TaskStatus;
  projectId: string;
  workspaceId: string;
  actorId: string;
}

export interface TaskDeletedPayload {
  taskId: string;
  projectId: string;
  workspaceId: string;
  actorId: string;
}

export interface ServerToClientEvents {
  'task:created': (payload: TaskCreatedPayload) => void;
  'task:updated': (payload: TaskUpdatedPayload) => void;
  'task:moved': (payload: TaskMovedPayload) => void;
  'task:deleted': (payload: TaskDeletedPayload) => void;
}

export type AppSocket = Socket<ServerToClientEvents>;

interface SocketContextValue {
  socket: AppSocket | null;
  isConnected: boolean;
}

const SocketContext = createContext<SocketContextValue>({
  socket: null,
  isConnected: false,
});

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { user, accessToken } = useAuth();
  const [socket, setSocket] = useState<AppSocket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const socketRef = useRef<AppSocket | null>(null);

  useEffect(() => {
    if (!user || !accessToken) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
        setSocket(null);
        setIsConnected(false);
      }
      return;
    }

    // If a socket already exists for this user, refresh its auth token without tearing down
    if (socketRef.current) {
      socketRef.current.auth = { token: accessToken };
      if (!socketRef.current.connected) {
        socketRef.current.connect();
      }
      return;
    }

    const socketUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
    const client: AppSocket = io(socketUrl, {
      auth: { token: accessToken },
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
    });

    client.on('connect', () => {
      setIsConnected(true);
    });

    client.on('disconnect', () => {
      setIsConnected(false);
    });

    client.on('connect_error', async (err) => {
      setIsConnected(false);
      if (err.message.toLowerCase().includes('unauthorized')) {
        const freshToken = await refreshAccessToken();
        if (freshToken && socketRef.current === client) {
          client.auth = { token: freshToken };
          client.connect();
        }
      }
    });

    socketRef.current = client;
    setSocket(client);

    return () => {
      client.removeAllListeners();
      client.disconnect();
      if (socketRef.current === client) {
        socketRef.current = null;
      }
      setSocket(null);
      setIsConnected(false);
    };
  }, [user?.id, accessToken]);

  const value = useMemo(() => ({ socket, isConnected }), [socket, isConnected]);

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

export function useSocket(): SocketContextValue {
  return useContext(SocketContext);
}
