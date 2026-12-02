import { apiFetch } from './httpClient';
import type {
  AdminAuditEntry,
  AdminChallengeInspect,
  AdminChallengeStart,
  AdminEditableConfig,
  AdminOverviewData,
  AdminReferralsData,
  AdminSessionStatus,
  AdminUserRow,
  LicenseRecord,
  OfferConfigState,
  PassCodeRecord,
} from './storeTypes';

export function fetchAdminSession() {
  return apiFetch<AdminSessionStatus>('/api/admin/session');
}

export function startAdminChallenge(secret: string, approver?: string) {
  return apiFetch<AdminChallengeStart>('/api/admin/challenge/start', {
    method: 'POST',
    body: JSON.stringify(approver ? { secret, approver } : { secret }),
  });
}

export function inspectAdminChallenge(challengeId: string, nonce: string, approverTag = '') {
  const params = new URLSearchParams({ id: challengeId, nonce });
  if (approverTag) params.set('approver', approverTag);
  return apiFetch<AdminChallengeInspect>(`/api/admin/challenge/inspect?${params.toString()}`);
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

export function revokeAllAdminSessions() {
  return apiFetch<{ revokedAll: boolean; revokedCount: number }>('/api/admin/sessions/revoke-all', { method: 'POST' });
}

export function fetchAdminOverview() {
  return apiFetch<AdminOverviewData>('/api/admin/overview');
}

export function saveAdminConfig(payload: Partial<AdminEditableConfig>) {
  return apiFetch<{ saved: boolean; config: AdminEditableConfig; offer: OfferConfigState }>('/api/admin/config', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function listAdminUsers(query = '', filter = 'all') {
  const qs = new URLSearchParams({ q: query, filter }).toString();
  return apiFetch<{ total: number; users: AdminUserRow[]; now: number }>(`/api/admin/users?${qs}`);
}

export function extendAdminUserLicense(payload: { uid: string; days: number; maxDevices?: number; planName?: string }) {
  return apiFetch<{ extended: boolean; license: LicenseRecord }>('/api/admin/license/extend', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function revokeAdminUserLicense(payload: { uid: string; reason?: string }) {
  return apiFetch<{ revoked: boolean; license: LicenseRecord }>('/api/admin/license/revoke', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function setAdminReferralBlock(uid: string, blocked: boolean) {
  return apiFetch<{ updated: boolean; referralBlocked: boolean }>('/api/admin/user/referral-block', {
    method: 'POST',
    body: JSON.stringify({ uid, blocked }),
  });
}

export function fetchAdminReferrals() {
  return apiFetch<AdminReferralsData>('/api/admin/referrals');
}

export function fetchAdminAuditLogs() {
  return apiFetch<{ logs: AdminAuditEntry[] }>('/api/admin/audit');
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
