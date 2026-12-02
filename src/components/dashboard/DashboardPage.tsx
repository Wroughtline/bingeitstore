import React, { useCallback, useEffect, useState } from 'react';
import {
  reloadAuthSession,
  sendVerificationEmailToUser,
  signOutAccount,
  type AuthSession,
} from '../../lib/firebase';
import {
  applyReferralCode,
  claimLaunchOffer,
  fetchDashboard,
  redeemPassCode,
  requestServerVerificationEmail,
  type DashboardData,
} from '../../lib/storeApi';
import { BingeWord } from '../BingeWord';
import { CheckIcon, DownloadIcon, PlatformIcon, RefreshIcon, ShieldIcon } from '../Icons';
import { ActivityTimeline } from './ActivityTimeline';
import { ReferralHub } from './ReferralHub';
import { SubscriptionCard } from './SubscriptionCard';

interface DashboardPageProps {
  session: AuthSession | null;
  pendingReferralCode?: string;
  onClearPendingReferral?: () => void;
  onRequestAuth: () => void;
  onBackHome: () => void;
  onLicenseChanged: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  session,
  pendingReferralCode = '',
  onClearPendingReferral,
  onRequestAuth,
  onBackHome,
  onLicenseChanged,
}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [claimBusy, setClaimBusy] = useState(false);
  const [bannerMsg, setBannerMsg] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);

  const loadDashboard = useCallback(async () => {
    if (!session) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetchDashboard(session);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function handleClaimOffer() {
    if (!session) return;
    setError('');
    setBannerMsg('');
    setClaimBusy(true);
    try {
      const res = await claimLaunchOffer(session, pendingReferralCode);
      if (pendingReferralCode) onClearPendingReferral?.();
      setBannerMsg(
        res.referralReward?.settled && res.referralReward.refereeDays > 0
          ? `15-Day Launch Pass + ${res.referralReward.refereeDays} referral bonus days unlocked!`
          : 'Dec 1–15 Free 15-Day Launch Pass activated cleanly across all devices!'
      );
      await loadDashboard();
      onLicenseChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not activate launch pass.');
    } finally {
      setClaimBusy(false);
    }
  }

  async function handleSendVerification() {
    if (!session) return;
    setError('');
    setVerifyBusy(true);
    try {
      const srv = await requestServerVerificationEmail(session).catch(() => ({
        sent: false,
        handledByServer: false,
        alreadyVerified: false,
      }));
      if (srv.alreadyVerified) {
        await reloadAuthSession();
        await loadDashboard();
        return;
      }
      if (!srv.handledByServer) {
        await sendVerificationEmailToUser();
      }
      setBannerMsg(`Verification email sent to ${session.email}. Click the link in Gmail, then click "I Verified — Refresh".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setVerifyBusy(false);
    }
  }

  async function handleRefreshVerification() {
    setError('');
    setVerifyBusy(true);
    try {
      const res = await reloadAuthSession();
      await loadDashboard();
      if (res.emailVerified) {
        setBannerMsg('Email verified! You can now claim your free 15-day launch pass and earn referral rewards.');
      } else {
        setBannerMsg('Still waiting for email confirmation — check Inbox or Spam, then refresh again.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not refresh verification state.');
    } finally {
      setVerifyBusy(false);
    }
  }

  return (
    <section className="legal-shell" aria-label="Account dashboard">
      <div className="container dash-container">
        <div className="legal-topbar">
          <button type="button" className="btn btn-glass btn-sm" onClick={onBackHome}>
            ← BACK TO STORE
          </button>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {session && (
              <>
                <button
                  type="button"
                  className="btn btn-glass btn-sm"
                  onClick={loadDashboard}
                  disabled={loading}
                >
                  <RefreshIcon size={14} />
                  REFRESH
                </button>
                <button
                  type="button"
                  className="btn btn-nav-plain btn-sm"
                  onClick={() => signOutAccount()}
                >
                  SIGN OUT
                </button>
              </>
            )}
          </div>
        </div>

        {!session ? (
          <div className="legal-document">
            <header className="legal-doc-header">
              <span className="legal-kicker">SUBSCRIPTION · REFERRALS · DOWNLOADS</span>
              <h1 className="legal-title">USER DASHBOARD</h1>
              <p className="legal-lead" style={{ marginBottom: 0 }}>
                Sign in with Google or email to track your 15-day launch pass, invite friends for extra days, and download desktop/mobile installers.
              </p>
            </header>
            <button type="button" className="btn btn-gradient btn-lg" onClick={onRequestAuth}>
              SIGN IN TO OPEN DASHBOARD
            </button>
          </div>
        ) : loading && !data ? (
          <div className="legal-document">
            <p style={{ margin: 0, color: 'var(--muted)' }}>Loading dashboard for {session.email}…</p>
          </div>
        ) : data ? (
          <div className="dash-stack">
            <div className="dash-header-bar">
              <div>
                <span className="dash-kicker">
                  <BingeWord>BINGEIT</BingeWord> MEMBER PORTAL
                </span>
                <h1 className="dash-main-title">{data.user.email}</h1>
              </div>
              <div className="dash-badges">
                <span className={`pill ${data.user.emailVerified ? 'pill-ok' : 'pill-warn'}`}>
                  <ShieldIcon size={12} />
                  {data.user.emailVerified ? 'EMAIL VERIFIED' : 'EMAIL UNVERIFIED'}
                </span>
                <span className="pill tabular-nums">
                  {data.referrals.count} REFERRALS
                </span>
              </div>
            </div>

            {!data.user.emailVerified && (
              <div className="dash-verify-banner" role="region" aria-label="Email verification required">
                <div>
                  <strong>Verify your email to prevent abuse &amp; unlock the free 15-day launch pass.</strong>
                  <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>
                    Google Sign-In accounts verify automatically. Password accounts confirm once via email link.
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-bronze btn-sm"
                    disabled={verifyBusy}
                    onClick={handleSendVerification}
                  >
                    {verifyBusy ? 'SENDING…' : 'SEND VERIFICATION MAIL'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-glass btn-sm"
                    disabled={verifyBusy}
                    onClick={handleRefreshVerification}
                  >
                    <CheckIcon size={13} />
                    I VERIFIED — REFRESH
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="alert alert-error" role="alert" style={{ marginBottom: 0 }}>
                {error}
              </div>
            )}

            {bannerMsg && (
              <div className="alert alert-ok" role="status" style={{ marginBottom: 0 }}>
                {bannerMsg}
              </div>
            )}

            <div className="dash-kpi-grid tabular-nums">
              <div className="dash-kpi-box">
                <span>DAYS LEFT</span>
                <strong>{data.summary.active ? `${data.summary.daysRemaining}d ${data.summary.hoursRemaining}h` : '0d'}</strong>
              </div>
              <div className="dash-kpi-box">
                <span>INVITES CONVERTED</span>
                <strong>{data.referrals.count}</strong>
              </div>
              <div className="dash-kpi-box">
                <span>BONUS DAYS EARNED</span>
                <strong>+{data.referrals.bonusDaysEarned}D</strong>
              </div>
              <div className="dash-kpi-box">
                <span>DEVICE LIMIT</span>
                <strong>{data.license?.maxDevices || 3} DEVICES</strong>
              </div>
            </div>

            <div className="dash-two-col">
              <div className="dash-col">
                <SubscriptionCard
                  data={data}
                  claimBusy={claimBusy}
                  onClaimOffer={handleClaimOffer}
                  onOpenVerifyPrompt={handleSendVerification}
                  onRedeemCode={async (code) => {
                    await redeemPassCode(session, code);
                    await loadDashboard();
                    onLicenseChanged();
                    setBannerMsg('Pass key redeemed cleanly.');
                  }}
                />

                <div className="dash-card">
                  <div className="dash-card-head">
                    <div>
                      <span className="dash-kicker">INSTALLERS · {data.releaseTag?.toUpperCase() || 'LATEST'}</span>
                      <h2 className="dash-card-title">DEVICE DOWNLOADS</h2>
                    </div>
                  </div>
                  {data.summary.active && data.artifacts.length > 0 ? (
                    <div className="pass-list">
                      {data.artifacts.map((item) => (
                        <div className="download-item" key={item.id}>
                          <div className="release-row-left">
                            <PlatformIcon platform={item.platform} />
                            <div>
                              <div className="release-platform">{item.platform}</div>
                              <div className="release-arch">
                                {item.arch} · {item.format}
                              </div>
                            </div>
                          </div>
                          <a
                            className="btn btn-glass btn-sm"
                            href={item.url}
                            target={item.url.startsWith('/') ? undefined : '_blank'}
                            rel={item.url.startsWith('/') ? undefined : 'noopener noreferrer'}
                            download={item.filename}
                          >
                            <DownloadIcon size={14} />
                            GET
                          </a>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="dash-muted-copy" style={{ marginBottom: 0 }}>
                      Claim your free 15-day launch pass or redeem a pass key above to unlock signed macOS, Windows, and Android installers.
                    </p>
                  )}
                </div>
              </div>

              <div className="dash-col">
                <ReferralHub
                  data={data}
                  initialFriendCode={pendingReferralCode}
                  onApplyCode={async (code) => {
                    const res = await applyReferralCode(session, code);
                    onClearPendingReferral?.();
                    await loadDashboard();
                    onLicenseChanged();
                    return { settled: res.settled, bonusDays: res.bonusDays };
                  }}
                />
              </div>
            </div>

            <ActivityTimeline entries={data.timeline} />
          </div>
        ) : (
          <div className="legal-document">
            <div className="alert alert-error" role="alert">
              {error || 'Unable to load dashboard.'}
            </div>
            <button type="button" className="btn btn-glass" onClick={loadDashboard}>
              RETRY
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
