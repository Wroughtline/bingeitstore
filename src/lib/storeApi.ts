import type { AuthSession } from './firebase';
import { ApiClientError, apiFetch } from './httpClient';
import type {
  DashboardData,
  DownloadArtifact,
  HealthStatus,
  LicenseRecord,
  LicenseSummary,
  Plan,
} from './storeTypes';

export { ApiClientError };
export * from './storeTypes';
export * from './adminApi';

export function fetchHealth(): Promise<HealthStatus> {
  return apiFetch<HealthStatus>('/api/health');
}

export function fetchLicenseStatus(session: AuthSession) {
  return apiFetch<{
    uid: string;
    email: string;
    emailVerified?: boolean;
    licensed: boolean;
    license: LicenseRecord | null;
    summary?: LicenseSummary;
  }>('/api/license', {}, session);
}

export function fetchDashboard(session: AuthSession): Promise<DashboardData> {
  return apiFetch<DashboardData>('/api/dashboard', {}, session);
}

export function claimLaunchOffer(session: AuthSession, referralCode = '') {
  return apiFetch<{
    claimed: boolean;
    licensed: boolean;
    license: LicenseRecord;
    summary: LicenseSummary;
    referralCode: string;
    referralReward?: { settled: boolean; referrerDays: number; refereeDays: number } | null;
  }>(
    '/api/offer/claim',
    {
      method: 'POST',
      body: JSON.stringify({ referralCode: referralCode.trim() }),
    },
    session
  );
}

export function applyReferralCode(session: AuthSession, code: string) {
  return apiFetch<{
    applied: boolean;
    code: string;
    settled: boolean;
    bonusDays: number;
    licensed: boolean;
    license: LicenseRecord | null;
  }>(
    '/api/referral/apply',
    {
      method: 'POST',
      body: JSON.stringify({ code: code.trim() }),
    },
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

export function requestServerPasswordReset(email: string) {
  return apiFetch<{ sent: boolean; handledByServer: boolean }>('/api/auth/password-reset', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export function requestServerVerificationEmail(session: AuthSession) {
  return apiFetch<{ sent: boolean; handledByServer: boolean; alreadyVerified?: boolean }>(
    '/api/auth/send-verification',
    { method: 'POST' },
    session
  );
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
