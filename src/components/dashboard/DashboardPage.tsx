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
  formatOfferWindow,
  redeemPassCode,
  requestServerVerificationEmail,
  type DashboardData,
} from '../../lib/storeApi';
import { BingeWord } from '../BingeWord';
import { CheckIcon, DownloadIcon, PlatformIcon, RefreshIcon, ShieldIcon } from '../Icons';
import { ReferralHub } from './ReferralHub';
import { SubscriptionCard } from './SubscriptionCard';

interface DashboardPageProps {
  session: AuthSession | null;
  pendingReferralCode?: string;
  onClearPendingReferral?: () => void;
  onRequestAuth: () => void;
  onBackHome: () => void;
  onLicenseChanged: () => void;
  onClaimedGoToDownloads?: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  session,
  pendingReferralCode = '',
  onClearPendingReferral,
  onRequestAuth,
  onBackHome,
  onLicenseChanged,
  onClaimedGoToDownloads,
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
          : `${formatOfferWindow(data?.offer).shortRange} Free 15-Day Launch Pass activated cleanly across all devices!`
      );
      await loadDashboard();
      onLicenseChanged();
      onClaimedGoToDownloads?.();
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
    <section className="legal-shell dash-shell" aria-label="Account dashboard">
      <div className="container dash-container">
        <div className="legal-topbar">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className="btn btn-glass btn-sm" onClick={onBackHome}>
              ← BACK TO STORE
            </button>
            {onClaimedGoToDownloads && (
              <button type="button" className="btn btn-glass btn-sm" onClick={onClaimedGoToDownloads}>
                <DownloadIcon size={14} />
                DOWNLOADS
              </button>
            )}
          </div>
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
              <span className="legal-kicker">SUBSCRIPTION &amp; REFERRALS</span>
              <h1 className="legal-title">USER DASHBOARD</h1>
              <p className="legal-lead" style={{ marginBottom: 0 }}>
                Sign in with Google or email to check your active pass, manage license keys, and share invites.
              </p>
            </header>
            <button type="button" className="btn btn-gradient btn-lg" onClick={onRequestAuth}>
              SIGN IN TO OPEN DASHBOARD
            </button>
          </div>
        ) : loading && !data ? (
          <div className="legal-document">
            <p className="dash-muted-copy" style={{ margin: 0 }}>Loading dashboard for {session.email}…</p>
          </div>
        ) : data ? (
          <div className="dash-stack">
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

            <div className="dash-top-box">
              <div className="dash-header-bar">
                <div style={{ minWidth: 0 }}>
                  <span className="dash-kicker">
                    <BingeWord>BINGEIT</BingeWord> ACCOUNT
                  </span>
                  <h1 className="dash-main-title">{data.user.email}</h1>
                </div>
                <div className="dash-badges">
                  <span className={`pill ${data.user.emailVerified ? 'pill-ok' : 'pill-warn'}`}>
                    <ShieldIcon size={12} />
                    {data.user.emailVerified ? 'EMAIL VERIFIED' : 'EMAIL UNVERIFIED'}
                  </span>
                </div>
              </div>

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
            </div>

            {!data.user.emailVerified && (
              <div className="dash-verify-banner" role="region" aria-label="Email verification required">
                <div>
                  <strong>Verify your email to unlock your free 15-day launch pass.</strong>
                  <div className="dash-muted-copy" style={{ fontSize: 13, marginTop: 4 }}>
                    Google Sign-In verifies automatically. Password accounts verify once via email link.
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

            {data.summary.active && (
              <div className="dash-card" aria-label="Download builds">
                <div className="dash-card-head">
                  <div>
                    <span className="dash-kicker">INSTALLERS · {data.releaseTag || 'LATEST'}</span>
                    <h2 className="dash-card-title">Download BingeIt</h2>
                  </div>
                  <span className="pill pill-ok">
                    <CheckIcon size={13} />
                    UNLOCKED
                  </span>
                </div>
                {data.artifacts.length > 0 ? (
                  <div className="downloads-grid dash-downloads-grid">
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
                          className="btn btn-glass"
                          href={item.url}
                          target={item.url.startsWith('/') ? undefined : '_blank'}
                          rel={item.url.startsWith('/') ? undefined : 'noopener noreferrer'}
                          download={item.filename}
                        >
                          <DownloadIcon size={15} />
                          DOWNLOAD
                        </a>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="dash-muted-copy" style={{ margin: 0 }}>
                    Installer links are not loaded yet. Click Refresh above or open Downloads on the store page.
                  </p>
                )}
              </div>
            )}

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
