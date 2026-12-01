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
  const headers = new Headers(init.headers);
  if (session) {
    const token = await session.getToken();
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
  const res = await fetch(path, { credentials: 'include', ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiClientError(data.error || `Request failed (${res.status})`, res.status, data.code || '');
  }
  return data as T;
}
