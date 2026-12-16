'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, onSessionEnded, refreshSession, setAccessToken } from '@/lib/api';
import type { User } from '@/lib/types';

interface AuthState {
  user: User | null;
  isLoading: boolean;
  /** The API couldn't be reached while restoring the session (not the same as signed out). */
  unavailable: boolean;
  /** True right after the user signed out on purpose; pages then skip the "?next=" redirect. */
  signedOutOnPurpose: boolean;
  retry: () => void;
  login: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  startDemo: () => Promise<{ user: User; workspaceId: string }>;
  logout: () => Promise<void>;
  /** Forget the session in this tab after the server already ended it (sign out everywhere, account deleted). */
  clearSession: () => void;
  setUser: (user: User | null) => void;
}

const AuthContext = createContext<AuthState | null>(null);

type AuthResponse = { user: User; accessToken: string };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [signedOutOnPurpose, setSignedOutOnPurpose] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  // Restore the session on load. A sleeping free-tier API can take a while to
  // answer, so transient failures are retried before giving up.
  useEffect(() => {
    let active = true;
    (async () => {
      setIsLoading(true);
      setUnavailable(false);
      try {
        for (let i = 0; i < 4 && active; i++) {
          const { status } = await refreshSession();
          if (status === 'signed_out') return;
          if (status === 'ok') {
            const { user } = await api<{ user: User }>('/auth/me', { skipAuthRetry: true });
            if (active) setUser(user);
            return;
          }
          await wait(1500 * (i + 1));
        }
        if (active) setUnavailable(true);
      } catch {
        setAccessToken(null);
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [attempt]);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setSignedOutOnPurpose(true);
    setUser(null);
    qc.clear();
  }, [qc]);

  // Signed out from another tab or device, or the session was revoked.
  useEffect(
    () =>
      onSessionEnded(() => {
        if (!userRef.current) return;
        setUser(null);
        qc.clear();
        toast.message('Your session ended. Please sign in again.');
      }),
    [qc]
  );

  const accept = useCallback(
    (data: AuthResponse) => {
      // A different person now uses this tab: nothing cached may leak across.
      if (userRef.current?.id !== data.user.id) qc.clear();
      setAccessToken(data.accessToken);
      setSignedOutOnPurpose(false);
      setUser(data.user);
      return data.user;
    },
    [qc]
  );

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
      clearSession();
    }
  }, [clearSession]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const value = useMemo(
    () => ({ user, isLoading, unavailable, signedOutOnPurpose, retry, login, register, startDemo, logout, clearSession, setUser }),
    [user, isLoading, unavailable, signedOutOnPurpose, retry, login, register, startDemo, logout, clearSession]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
