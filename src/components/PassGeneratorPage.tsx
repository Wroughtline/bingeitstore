import React, { useCallback, useEffect, useState } from 'react';
import { isAdminApprovalEmailLink, type AuthSession } from '../lib/firebase';
import {
  fetchAdminOverview,
  fetchAdminSession,
  listAdminPasses,
  logoutAdminSession,
  revokeAllAdminSessions,
  type AdminOverviewData,
  type AdminSessionStatus,
  type PassCodeRecord,
} from '../lib/storeApi';
import { BingeWord } from './BingeWord';
import { CheckIcon, ShieldIcon } from './Icons';
import { AdminAuthGate } from './admin/AdminAuthGate';
import { AdminOverviewTab } from './admin/AdminOverviewTab';
import { AdminPassesTab } from './admin/AdminPassesTab';
import { AdminReferralsAuditTab } from './admin/AdminReferralsAuditTab';
import { AdminUsersTab } from './admin/AdminUsersTab';

interface PassGeneratorPageProps {
  session: AuthSession | null;
  onBackHome: () => void;
  onSelfPassGranted: () => void;
}

type AdminTab = 'overview' | 'users' | 'passes' | 'referrals';

export const PassGeneratorPage: React.FC<PassGeneratorPageProps> = ({
  session,
  onBackHome,
  onSelfPassGranted,
}) => {
  const [approvalParams] = useState<{
    challengeId: string;
    nonce: string;
    approverTag: string;
    rawUrl: string;
    isEmailLink: boolean;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    const sp = new URLSearchParams(window.location.search);
    const approveId = sp.get('approve')?.trim() || '';
    const nonce = sp.get('nonce')?.trim() || '';
    const approverTag = sp.get('approver')?.trim() || '';
    if (!approveId || !nonce) return null;
    const rawUrl = window.location.href;
    return { challengeId: approveId, nonce, approverTag, rawUrl, isEmailLink: isAdminApprovalEmailLink(rawUrl) };
  });

  useEffect(() => {
    if (approvalParams && typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState({}, '', window.location.pathname || '/pass-gen');
    }
  }, [approvalParams]);

  const [adminStatus, setAdminStatus] = useState<AdminSessionStatus | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [overviewBusy, setOverviewBusy] = useState(false);
  const [recentPasses, setRecentPasses] = useState<PassCodeRecord[]>([]);

  const refreshAdminState = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const status = await fetchAdminSession();
      setAdminStatus(status);
      if (status.authorized) {
        setOverviewBusy(true);
        const [ovRes, listRes] = await Promise.all([
          fetchAdminOverview().catch(() => null),
          listAdminPasses().catch(() => ({ passes: [] })),
        ]);
        if (ovRes) setOverview(ovRes);
        setRecentPasses(listRes.passes || []);
      } else {
        setOverview(null);
        setRecentPasses([]);
      }
    } finally {
      setCheckingAuth(false);
      setOverviewBusy(false);
    }
  }, []);

  useEffect(() => {
    refreshAdminState();
  }, [refreshAdminState]);

  async function handleLock() {
    await logoutAdminSession().catch(() => {});
    setOverview(null);
    setRecentPasses([]);
    await refreshAdminState();
  }

  async function handleRevokeAll() {
    await revokeAllAdminSessions().catch(() => {});
    setOverview(null);
    setRecentPasses([]);
    await refreshAdminState();
  }

  const authorized = Boolean(adminStatus?.authorized && !approvalParams);

  return (
    <section className="legal-shell">
      <div className="container dash-container">
        <div className="legal-topbar">
          <button type="button" className="btn btn-glass btn-sm" onClick={onBackHome}>
            ← BACK TO <BingeWord>BINGEIT</BingeWord>
          </button>
          <span className="legal-pill">
            <ShieldIcon size={13} />
            {adminStatus?.projectId ? `DB: ${adminStatus.projectId} · ` : ''}2FA PROTECTED
          </span>
        </div>

        <div className="legal-document">
          <header className="legal-doc-header">
            <span className="legal-kicker">OWNER CONSOLE · 2FA EMAIL APPROVAL · NOT INDEXED</span>
            <h1 className="legal-title">
              <BingeWord>BINGEIT</BingeWord> ADMIN CONSOLE
            </h1>
            <p className="legal-lead" style={{ marginBottom: 0 }}>
              {authorized && adminStatus?.approverMasked
                ? `Protected by owner passcode + verified email approval (${adminStatus.approverMasked}).`
                : 'Protected by owner passcode + strict server-verified email 2FA.'}
            </p>
          </header>

          {!authorized ? (
            <AdminAuthGate
              approvalParams={approvalParams}
              adminStatus={adminStatus}
              checkingAuth={checkingAuth}
              onSessionClaimed={refreshAdminState}
            />
          ) : (
            <div className="passgen-stack">
              <div className="portal-box portal-inline" style={{ padding: '14px 20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span className="pill pill-ok">
                    <CheckIcon size={13} />
                    2FA VERIFIED ({adminStatus?.email})
                  </span>
                  {adminStatus?.expiresAtMs ? (
                    <span className="pill tabular-nums">
                      SESSION UNTIL {new Date(adminStatus.expiresAtMs).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    </span>
                  ) : null}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-glass btn-sm" onClick={handleRevokeAll}>
                    REVOKE ALL SESSIONS
                  </button>
                  <button type="button" className="btn btn-glass btn-sm" onClick={handleLock}>
                    LOCK SESSION
                  </button>
                </div>
              </div>

              <div className="admin-tabs-bar" role="tablist" aria-label="Admin sections">
                {([
                  { id: 'overview', label: 'OVERVIEW & OFFER' },
                  { id: 'users', label: 'USERS & LICENSES' },
                  { id: 'passes', label: 'PASS KEYS' },
                  { id: 'referrals', label: 'REFERRALS & AUDIT' },
                ] as const).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === item.id}
                    className={`tab-btn ${tab === item.id ? 'tab-btn-active' : ''}`}
                    onClick={() => setTab(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {tab === 'overview' && (
                <AdminOverviewTab
                  overview={overview}
                  loading={overviewBusy}
                  onRefresh={refreshAdminState}
                />
              )}

              {tab === 'users' && (
                <AdminUsersTab onMutated={refreshAdminState} />
              )}

              {tab === 'passes' && (
                <AdminPassesTab
                  session={session}
                  passes={recentPasses}
                  onRefresh={refreshAdminState}
                  onSelfPassGranted={onSelfPassGranted}
                />
              )}

              {tab === 'referrals' && <AdminReferralsAuditTab />}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
