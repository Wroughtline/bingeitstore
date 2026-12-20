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

export interface OfferWindowLabels {
  shortRange: string;
  longRange: string;
  startLabel: string;
  endLabel: string;
}

const DEFAULT_OFFER_WINDOW: OfferWindowLabels = {
  shortRange: 'Dec 1–31',
  longRange: 'Dec 1 – Dec 31, 2026',
  startLabel: 'Dec 1, 2026',
  endLabel: 'Dec 31, 2026',
};

function readIstDateParts(ms: number) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
  return Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value])) as {
    month: string;
    day: string;
    year: string;
  };
}

/** Formats promo claim window dates consistently in IST, defaulting to Dec 1–31, 2026 before health loads. */
export function formatOfferWindow(
  offer?: { startsAt?: string; endsAt?: string } | null
): OfferWindowLabels {
  const startMs = Date.parse(offer?.startsAt || '');
  const endMs = Date.parse(offer?.endsAt || '');
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return DEFAULT_OFFER_WINDOW;
  }
  const start = readIstDateParts(startMs);
  const end = readIstDateParts(endMs);
  const sameMonthYear = start.month === end.month && start.year === end.year;
  return {
    shortRange: sameMonthYear
      ? `${start.month} ${start.day}–${end.day}`
      : `${start.month} ${start.day} – ${end.month} ${end.day}`,
    longRange: `${start.month} ${start.day} – ${end.month} ${end.day}, ${end.year}`,
    startLabel: `${start.month} ${start.day}, ${start.year}`,
    endLabel: `${end.month} ${end.day}, ${end.year}`,
  };
}

export function isClientLicenseActive(
  license: LicenseRecord | null | undefined,
  summary?: LicenseSummary | null
): boolean {
  if (summary) return Boolean(summary.active);
  if (!license) return false;
  if (license.status !== 'active' || license.licensed === false) return false;
  const now = Date.now();
  if (license.expiresAt) {
    const exp = Date.parse(license.expiresAt);
    if (!Number.isFinite(exp) || exp <= now) return false;
  }
  if (license.expiresAtMs !== undefined && license.expiresAtMs !== null) {
    if (!Number.isFinite(license.expiresAtMs) || license.expiresAtMs <= now) return false;
  }
  return true;
}

export function fetchHealth(): Promise<HealthStatus> {
  return apiFetch<HealthStatus>('/api/health');
}

export function fetchLicenseStatus(session: AuthSession) {
  return apiFetch<{
    uid: string;
    email: string;
    emailVerified?: boolean;
    promoClaimed?: boolean;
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
