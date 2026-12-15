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
let inflightRefresh: Promise<string | null> | null = null;
const listeners = new Set<(token: string | null) => void>();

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

/** One refresh at a time, shared by every caller (tabs race safely server-side). */
export function refreshAccessToken(): Promise<string | null> {
  inflightRefresh ??= (async () => {
    try {
      const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' });
      const data = res.ok ? ((await res.json()) as { accessToken?: string }) : null;
      setAccessToken(data?.accessToken ?? null);
      return data?.accessToken ?? null;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();
  return inflightRefresh;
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

export const errorMessage = (err: unknown, fallback = 'Something went wrong') =>
  err instanceof ApiError || err instanceof Error ? err.message : fallback;
