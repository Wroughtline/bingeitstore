import type { AuthSession } from './firebase';

export class ApiClientError extends Error {
  code: string;
  status: number;
  constructor(message: string, status: number, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  session?: AuthSession | null,
  extraHeaders?: Record<string, string>
): Promise<T> {
  const buildHeaders = async (forceRefresh: boolean) => {
    const headers = new Headers(init.headers);
    let token = '';
    if (session) {
      token = await session.getToken(forceRefresh);
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (extraHeaders) {
      for (const [k, v] of Object.entries(extraHeaders)) {
        if (v) headers.set(k, v);
      }
    }
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return { headers, token };
  };

  const first = await buildHeaders(false);
  let res = await fetch(path, { credentials: 'include', ...init, headers: first.headers });
  if (res.status === 401 && session && session.mode === 'firebase') {
    const retry = await buildHeaders(true).catch(() => null);
    if (retry && retry.token && retry.token !== first.token) {
      res = await fetch(path, { credentials: 'include', ...init, headers: retry.headers });
    }
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiClientError(data.error || `Request failed (${res.status})`, res.status, data.code || '');
  }
  return data as T;
}
