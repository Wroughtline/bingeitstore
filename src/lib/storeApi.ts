import type { AuthSession } from './firebase';

export interface Plan {
  id: string;
  name: string;
  priceUsd: number;
  priceInr: number;
  durationDays?: number;
  billingCycle?: string;
  maxDevices: number;
  summary: string;
  features: string[];
}

export interface LicenseRecord {
  uid: string;
  email: string;
  planId: string;
  planName: string;
  status: string;
  licensed: boolean;
  maxDevices: number;
  licenseKey: string;
  provider: string;
  expiresAt?: string;
  updatedAt: string;
}

export interface DownloadArtifact {
  id: string;
  platform: string;
  arch: string;
  format: string;
  filename: string;
  url: string;
}

export interface HealthStatus {
  ok: boolean;
  firebaseConfigured: boolean;
  firestoreAdminConfigured?: boolean;
  razorpayConfigured: boolean;
  stripeConfigured: boolean;
  githubProxyConfigured?: boolean;
  tokenSecretConfigured?: boolean;
  latestVersion?: string | null;
  sandboxMode: boolean;
  plans: Plan[];
}

export interface PassCodeRecord {
  code: string;
  status: 'unused' | 'redeemed' | 'revoked' | string;
  planId: string;
  planName: string;
  durationDays: number;
  maxDevices: number;
  note?: string;
  createdBy?: string;
  createdAt: string;
  redeemedByEmail?: string;
  redeemedAt?: string;
  redeemUrl?: string;
}

export interface AdminSessionStatus {
  authorized: boolean;
  method: '2fa_email' | null;
  twoFactorRequired?: boolean;
  approverMasked?: string;
  adminConfigured: boolean;
  secretConfigured: boolean;
  firestoreAdminConfigured: boolean;
  projectId: string;
  email: string;
  expiresAtMs?: number;
}

export interface AdminChallengeStart {
  challengeId: string;
  pollToken: string;
  expiresAtMs: number;
  approverMasked: string;
}

export interface AdminChallengeInspect {
  challengeId: string;
  status: 'pending' | 'approved' | 'claimed' | string;
  expiresAtMs: number;
  createdAtMs: number;
  requesterUaSummary: string;
  requesterIpMasked: string;
  approverEmail: string;
}

async function apiFetch<T>(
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
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function fetchHealth(): Promise<HealthStatus> {
  return apiFetch<HealthStatus>('/api/health');
}

export function fetchLicenseStatus(session: AuthSession) {
  return apiFetch<{ uid: string; email: string; licensed: boolean; license: LicenseRecord | null }>(
    '/api/license',
    {},
    session
  );
}

export function fetchDownloads(session: AuthSession) {
  return apiFetch<{ licenseKey: string; planName: string; expiresAt?: string; artifacts: DownloadArtifact[] }>(
    '/api/downloads',
    {},
    session
  );
}

export function createCheckoutOrder(
  session: AuthSession,
  planId: string,
  provider: 'razorpay' | 'stripe' | 'sandbox'
) {
  return apiFetch<{
    provider: 'razorpay' | 'stripe' | 'sandbox';
    orderId?: string;
    orderToken?: string;
    amount?: number;
    currency?: string;
    keyId?: string;
    sessionId?: string;
    checkoutUrl?: string;
    plan: Plan;
  }>(
    '/api/checkout/create',
    {
      method: 'POST',
      body: JSON.stringify({ planId, provider }),
    },
    session
  );
}

export function verifyCheckoutPayment(
  session: AuthSession,
  payload: Record<string, string>
) {
  return apiFetch<{ licensed: boolean; license: LicenseRecord }>(
    '/api/checkout/verify',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    session
  );
}

export function redeemPassCode(session: AuthSession, code: string) {
  return apiFetch<{ licensed: boolean; license: LicenseRecord }>(
    '/api/pass/redeem',
    {
      method: 'POST',
      body: JSON.stringify({ code }),
    },
    session
  );
}

export function fetchAdminSession() {
  return apiFetch<AdminSessionStatus>('/api/admin/session');
}

export function startAdminChallenge(secret: string) {
  return apiFetch<AdminChallengeStart>('/api/admin/challenge/start', {
    method: 'POST',
    body: JSON.stringify({ secret }),
  });
}

export function inspectAdminChallenge(challengeId: string, nonce: string) {
  const qs = new URLSearchParams({ id: challengeId, nonce }).toString();
  return apiFetch<AdminChallengeInspect>(`/api/admin/challenge/inspect?${qs}`);
}

export function approveAdminChallenge(
  idToken: string,
  challengeId: string,
  approvalNonce: string
) {
  return apiFetch<{ approved: boolean; challengeId: string }>(
    '/api/admin/challenge/approve',
    {
      method: 'POST',
      body: JSON.stringify({ challengeId, approvalNonce }),
    },
    null,
    { Authorization: `Bearer ${idToken}` }
  );
}

export function claimAdminChallenge(challengeId: string, pollToken: string) {
  return apiFetch<{
    status: 'pending' | 'claimed';
    authorized?: boolean;
    expiresAtMs?: number;
    email?: string;
  }>('/api/admin/challenge/claim', {
    method: 'POST',
    body: JSON.stringify({ challengeId, pollToken }),
  });
}

export function logoutAdminSession() {
  return apiFetch<{ loggedOut: boolean }>('/api/admin/logout', { method: 'POST' });
}

export function listAdminPasses() {
  return apiFetch<{ passes: PassCodeRecord[] }>('/api/admin/pass/list');
}

export function generateAdminPasses(
  payload: { durationDays: number; maxDevices?: number; note?: string; count?: number; planName?: string }
) {
  return apiFetch<{ codes: string[]; records: PassCodeRecord[] }>('/api/admin/pass/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function grantAdminPass(
  payload: { email: string; password?: string; durationDays: number; maxDevices?: number; planName?: string }
) {
  return apiFetch<{
    status: 'active' | 'pending';
    createdAccount: boolean;
    uid?: string;
    email: string;
    license?: LicenseRecord;
    licenseKey?: string;
    durationDays?: number;
    message?: string;
  }>('/api/admin/pass/grant', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function revokeAdminPass(code: string) {
  return apiFetch<{ revoked: boolean; record: PassCodeRecord }>('/api/admin/pass/revoke', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export function requestServerPasswordReset(email: string) {
  return apiFetch<{ sent: boolean; handledByServer: boolean }>('/api/auth/password-reset', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export function createAppAuthHandoff(payload: {
  idToken: string;
  refreshToken: string;
  callback: string;
  state: string;
}) {
  return apiFetch<{ redirectUrl: string; expiresAtMs: number }>('/api/app-auth/handoff', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

let rzpPromise: Promise<void> | null = null;
export function loadRazorpayScript(): Promise<void> {
  if ((window as unknown as { Razorpay?: unknown }).Razorpay) return Promise.resolve();
  if (!rzpPromise) {
    rzpPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        rzpPromise = null;
        reject(new Error('Could not load Razorpay checkout SDK.'));
      };
      document.head.appendChild(s);
    });
  }
  return rzpPromise;
}
