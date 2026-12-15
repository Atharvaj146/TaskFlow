'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, refreshAccessToken, setAccessToken } from '@/lib/api';
import type { User } from '@/lib/types';

interface AuthState {
  user: User | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  startDemo: () => Promise<{ user: User; workspaceId: string }>;
  logout: () => Promise<void>;
  setUser: (user: User | null) => void;
}

const AuthContext = createContext<AuthState | null>(null);

type AuthResponse = { user: User; accessToken: string };

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (await refreshAccessToken()) {
          const { user } = await api<{ user: User }>('/auth/me', { skipAuthRetry: true });
          if (active) setUser(user);
        }
      } catch {
        setAccessToken(null);
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const accept = useCallback((data: AuthResponse) => {
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  }, []);

  const login = useCallback(
    (email: string, password: string) =>
      api<AuthResponse>('/auth/login', { method: 'POST', body: { email, password }, skipAuthRetry: true }).then(accept),
    [accept]
  );

  const register = useCallback(
    (name: string, email: string, password: string) =>
      api<AuthResponse>('/auth/register', { method: 'POST', body: { name, email, password }, skipAuthRetry: true }).then(accept),
    [accept]
  );

  const startDemo = useCallback(async () => {
    const data = await api<AuthResponse & { workspaceId: string }>('/auth/demo', { method: 'POST', skipAuthRetry: true });
    return { user: accept(data), workspaceId: data.workspaceId };
  }, [accept]);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST', skipAuthRetry: true });
    } finally {
      setAccessToken(null);
      setUser(null);
      qc.clear();
    }
  }, [qc]);

  const value = useMemo(
    () => ({ user, isLoading, login, register, startDemo, logout, setUser }),
    [user, isLoading, login, register, startDemo, logout]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
