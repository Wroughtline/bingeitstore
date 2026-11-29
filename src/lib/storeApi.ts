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

async function apiFetch<T>(path: string, init: RequestInit = {}, session?: AuthSession | null): Promise<T> {
  const headers = new Headers(init.headers);
  if (session) {
    const token = await session.getToken();
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers });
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
