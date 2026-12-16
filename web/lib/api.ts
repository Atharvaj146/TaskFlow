/**
 * Thin fetch wrapper. All REST calls go through the Next.js `/api` rewrite so
 * the httpOnly refresh cookie lives on the web origin. The access token is
 * kept only in memory and refreshed transparently on a 401.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** First validation message for a field, if any. */
  field(name: string): string | undefined {
    const value = this.details?.[name];
    return Array.isArray(value) ? (value[0] as string | undefined) : undefined;
  }
}

let accessToken: string | null = null;
let inflightRefresh: Promise<RefreshOutcome> | null = null;
const listeners = new Set<(token: string | null) => void>();
const sessionEndedListeners = new Set<() => void>();

export function setAccessToken(token: string | null) {
  accessToken = token;
  listeners.forEach((l) => l(token));
}

export function getAccessToken() {
  return accessToken;
}

export function subscribeAccessToken(listener: (token: string | null) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Fires when the server says the session is over (signed out elsewhere, revoked, expired). */
export function onSessionEnded(listener: () => void) {
  sessionEndedListeners.add(listener);
  return () => void sessionEndedListeners.delete(listener);
}

/**
 * `signed_out`: the server has no session for this browser.
 * `unavailable`: the API couldn't answer (cold start, network, rate limit); the
 * session may well still be valid, so nothing is thrown away.
 */
export type RefreshOutcome = { token: string | null; status: 'ok' | 'signed_out' | 'unavailable' };

/** One refresh at a time, shared by every caller (tabs race safely server-side). */
export function refreshSession(): Promise<RefreshOutcome> {
  inflightRefresh ??= (async (): Promise<RefreshOutcome> => {
    // If someone signs in while this refresh is in flight, its (older) answer must not win.
    const tokenAtStart = accessToken;
    const superseded = () => accessToken !== tokenAtStart;
    try {
      const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' });
      if (res.ok && res.status !== 204) {
        const data = (await res.json()) as { accessToken?: string };
        if (superseded()) return { token: accessToken, status: 'ok' };
        if (data.accessToken) {
          setAccessToken(data.accessToken);
          return { token: data.accessToken, status: 'ok' };
        }
      }
      if (superseded()) return { token: accessToken, status: accessToken ? 'ok' : 'signed_out' };
      if (res.status === 204 || res.status === 401) {
        const hadSession = accessToken !== null;
        setAccessToken(null);
        if (hadSession) sessionEndedListeners.forEach((l) => l());
        return { token: null, status: 'signed_out' };
      }
      return { token: null, status: 'unavailable' };
    } catch {
      return { token: null, status: 'unavailable' };
    } finally {
      inflightRefresh = null;
    }
  })();
  return inflightRefresh;
}

export async function refreshAccessToken(): Promise<string | null> {
  return (await refreshSession()).token;
}

interface Options extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuthRetry?: boolean;
}

export async function api<T>(path: string, { body, skipAuthRetry, headers, ...init }: Options = {}): Promise<T> {
  const url = `/api${path.startsWith('/') ? path : `/${path}`}`;
  const send = (token: string | null) =>
    fetch(url, {
      ...init,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headers as Record<string, string> | undefined),
      },
    });

  let res = await send(accessToken);
  if (res.status === 401 && !skipAuthRetry) {
    const fresh = await refreshAccessToken();
    if (fresh) res = await send(fresh);
  }

  const payload = (res.headers.get('content-type') ?? '').includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    const message = typeof payload?.error === 'string' ? payload.error : `Request failed (${res.status})`;
    throw new ApiError(message, res.status, payload?.details);
  }
  return payload as T;
}

/** The most useful message for an error: the first field problem beats a generic "Validation error". */
export const errorMessage = (err: unknown, fallback = 'Something went wrong') => {
  if (err instanceof ApiError) {
    if (err.status === 400 && err.details) {
      for (const value of Object.values(err.details)) {
        if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
      }
    }
    return err.message;
  }
  if (err instanceof TypeError) return "Couldn't reach the server. Check your connection and try again.";
  return err instanceof Error ? err.message : fallback;
};
