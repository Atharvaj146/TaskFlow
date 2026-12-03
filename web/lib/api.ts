export class ApiError extends Error {
  status: number;
  details?: Record<string, string[]>;

  constructor(message: string, status: number, details?: Record<string, string[]>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

let inMemoryAccessToken: string | null = null;
let inflightRefresh: Promise<string | null> | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
  tokenListeners.forEach((listener) => listener(token));
}

export function subscribeAccessToken(listener: (token: string | null) => void): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export async function refreshAccessToken(): Promise<string | null> {
  if (inflightRefresh) {
    return inflightRefresh;
  }

  inflightRefresh = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
      });

      if (!res.ok) {
        setAccessToken(null);
        return null;
      }

      const data = (await res.json()) as { accessToken?: string };
      if (!data.accessToken) {
        setAccessToken(null);
        return null;
      }

      setAccessToken(data.accessToken);
      return data.accessToken;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();

  return inflightRefresh;
}

interface ApiFetchOptions extends RequestInit {
  skipAuthRetry?: boolean;
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { skipAuthRetry = false, headers: customHeaders, body, ...rest } = options;

  const buildHeaders = (token: string | null): HeadersInit => {
    const base: Record<string, string> = {};
    if (body && !(body instanceof FormData)) {
      base['Content-Type'] = 'application/json';
    }
    if (token) {
      base['Authorization'] = `Bearer ${token}`;
    }
    return {
      ...base,
      ...(customHeaders as Record<string, string> | undefined),
    };
  };

  const url = path.startsWith('/api') ? path : `/api${path.startsWith('/') ? path : `/${path}`}`;

  let res = await fetch(url, {
    ...rest,
    body,
    credentials: 'include',
    headers: buildHeaders(inMemoryAccessToken),
  });

  if (res.status === 401 && !skipAuthRetry) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      res = await fetch(url, {
        ...rest,
        body,
        credentials: 'include',
        headers: buildHeaders(newToken),
      });
    }
  }

  const contentType = res.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const message =
      (payload && typeof payload.error === 'string' && payload.error) ||
      `Request failed with status ${res.status}`;
    throw new ApiError(message, res.status, payload?.details);
  }

  return payload as T;
}
