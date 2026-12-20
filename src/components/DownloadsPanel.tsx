import React, { useRef, useState } from 'react';
import type { AuthSession } from '../lib/firebase';
import { isClientLicenseActive, type DownloadArtifact, type LicenseRecord, type LicenseSummary } from '../lib/storeApi';
import { usePathHighlight } from '../lib/usePathHighlight';
import { CheckIcon, DownloadIcon, LockIcon, PlatformIcon } from './Icons';

interface DownloadsPanelProps {
  session: AuthSession | null;
  loading: boolean;
  license: LicenseRecord | null;
  licenseSummary?: LicenseSummary | null;
  promoClaimed?: boolean;
  gatewayActive?: boolean;
  artifacts: DownloadArtifact[];
  error: string;
  offerDays?: number;
  offerActive?: boolean;
  offerWindowLabel?: string;
  downloadHighlightKey?: number;
  onRequestAuth: () => void;
  onClaimOffer: () => void;
  onBuyPass?: () => void;
  onOpenDashboard: () => void;
  onRefresh: () => void;
  onRedeemCode?: (code: string) => Promise<void>;
}

export const DownloadsPanel: React.FC<DownloadsPanelProps> = ({
  session,
  loading,
  license,
  licenseSummary = null,
  promoClaimed = false,
  gatewayActive = false,
  artifacts,
  error,
  offerDays = 15,
  offerActive = true,
  offerWindowLabel = 'Dec 1 – Dec 31, 2026',
  downloadHighlightKey = 0,
  onRequestAuth,
  onClaimOffer,
  onBuyPass,
  onOpenDashboard,
  onRefresh,
  onRedeemCode,
}) => {
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [redeemInput, setRedeemInput] = useState('');
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemError, setRedeemError] = useState('');
  const gridRef = useRef<HTMLDivElement>(null);
  const hasActiveLicense = isClientLicenseActive(license, licenseSummary);
  const { blinking: downloadsBlinking, stopBlinking: stopDownloadsBlink } = usePathHighlight(
    gridRef,
    downloadHighlightKey,
    Boolean(session && hasActiveLicense && artifacts.length > 0)
  );

  async function handleRedeemSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!onRedeemCode) return;
    const cleaned = redeemInput.trim().toUpperCase();
    if (!cleaned) {
      setRedeemError('Enter a valid pass key.');
      return;
    }
    setRedeemError('');
    setRedeemBusy(true);
    try {
      await onRedeemCode(cleaned);
      setRedeemInput('');
      setRedeemOpen(false);
    } catch (err) {
      setRedeemError(err instanceof Error ? err.message : 'Could not redeem pass key.');
    } finally {
      setRedeemBusy(false);
    }
  }

  if (!session) {
    return (
      <div className="portal-inner-card portal-inline">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <LockIcon size={18} />
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, letterSpacing: '0.12em' }}>
              SIGN IN TO DOWNLOAD
            </h3>
          </div>
          <p className="section-lead" style={{ fontSize: '0.9375rem' }}>
            Unlock signed macOS, Windows, and Android installers with an active pass.
          </p>
        </div>
        <button type="button" className="btn btn-gradient btn-signin-blink" onClick={onRequestAuth}>
          SIGN IN
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="portal-inner-card" aria-live="polite">
        <p className="section-lead" style={{ fontSize: '0.9375rem' }}>
          Checking license for {session.email}…
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="portal-inner-card portal-inline">
        <div className="alert alert-error" role="alert" style={{ marginBottom: 0, flex: '1 1 auto' }}>
          {error}
        </div>
        <button type="button" className="btn btn-glass" onClick={onRefresh}>
          RETRY
        </button>
      </div>
    );
  }

  if (!hasActiveLicense) {
    const isRevoked = Boolean(licenseSummary?.revoked || license?.status === 'revoked');
    const isExpired = Boolean(
      !isRevoked &&
      (licenseSummary?.expired ||
        (license?.expiresAt && Number.isFinite(Date.parse(license.expiresAt)) && Date.parse(license.expiresAt) <= Date.now()))
    );
    const usedLaunchOffer = Boolean(promoClaimed || (isExpired && license?.provider === 'dec_launch_offer'));
    const expiredDateLabel = license?.expiresAt
      ? new Date(license.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
      : '';
    const statusHeading = isRevoked ? 'PASS SUSPENDED' : isExpired ? 'PASS EXPIRED' : 'NO ACTIVE PASS';
    const statusCopy = isRevoked
      ? `Access paused${license?.revokedReason ? `: ${license.revokedReason}` : ''}. Redeem an activation key or contact support.`
      : isExpired && usedLaunchOffer
        ? `Your launch pass expired${expiredDateLabel ? ` on ${expiredDateLabel}` : ''}. Redeem an activation key or check your Dashboard to download builds.`
        : isExpired
          ? `Your previous pass expired${expiredDateLabel ? ` on ${expiredDateLabel}` : ''}. ${offerActive && !usedLaunchOffer ? `Claim the free ${offerDays}-day launch pass (${offerWindowLabel}) or redeem an activation key to download builds.` : 'Redeem an activation key or check your Dashboard to download builds.'}`
          : offerActive && !usedLaunchOffer
            ? `Claim the free ${offerDays}-day launch pass (${offerWindowLabel}) or redeem an activation key to download builds.`
            : 'Track invites in your Dashboard or redeem an activation pass key to download builds.';

    return (
      <div className="portal-inner-card">
        <div className="portal-inline" style={{ width: '100%' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, letterSpacing: '0.12em' }}>
                {statusHeading}
              </h3>
              <span className="pill">{session.email}</span>
            </div>
            <p className="section-lead" style={{ fontSize: '0.9375rem' }}>
              {statusCopy}
            </p>
          </div>
          <div className="portal-actions">
            <button type="button" className="btn btn-glass" onClick={onOpenDashboard}>
              OPEN DASHBOARD
            </button>
            <button type="button" className="btn btn-glass" onClick={onRefresh}>
              REFRESH
            </button>
            {onRedeemCode && (
              <button
                type="button"
                className="btn btn-glass"
                onClick={() => {
                  setRedeemOpen((v) => !v);
                  setRedeemError('');
                }}
              >
                {redeemOpen ? 'CLOSE KEY' : 'REDEEM KEY'}
              </button>
            )}
            {offerActive && !usedLaunchOffer ? (
              <button type="button" className="btn btn-bronze" onClick={onClaimOffer}>
                CLAIM FREE {offerDays}D PASS
              </button>
            ) : gatewayActive && onBuyPass ? (
              <button type="button" className="btn btn-bronze" onClick={onBuyPass}>
                RENEW ANNUAL PASS
              </button>
            ) : null}
          </div>
        </div>

        {redeemOpen && onRedeemCode && (
          <form className="redeem-form" onSubmit={handleRedeemSubmit}>
            <div className="redeem-row">
              <input
                type="text"
                className="input mono"
                aria-label="Pass activation key"
                value={redeemInput}
                onChange={(e) => setRedeemInput(e.target.value)}
                placeholder="BI-XXXX-XXXX-XXXX-XXXX"
                maxLength={40}
                disabled={redeemBusy}
              />
              <button type="submit" className="btn btn-light-invert" disabled={redeemBusy}>
                {redeemBusy ? 'ACTIVATING…' : 'ACTIVATE PASS'}
              </button>
            </div>
            {redeemError && (
              <div className="alert alert-error" role="alert" style={{ marginTop: 10, marginBottom: 0 }}>
                {redeemError}
              </div>
            )}
          </form>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="license-bar">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, letterSpacing: '0.12em' }}>
              {license?.planName || 'ACTIVE PASS'}
            </h3>
            <span className="pill pill-ok">
              <CheckIcon size={13} />
              ACTIVE
            </span>
          </div>
          <p className="section-lead" style={{ fontSize: '0.9rem' }}>
            Signed in as <strong style={{ color: '#FFFFFF', fontWeight: 700 }}>{session.email}</strong>
            {license?.expiresAt ? ` · valid through ${new Date(license.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}.
          </p>
        </div>
      </div>

      {artifacts.length > 0 ? (
        <div className="downloads-grid" ref={gridRef}>
          {artifacts.map((item) => (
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
                className={`btn btn-glass${downloadsBlinking ? ' btn-path-blink' : ''}`}
                href={item.url}
                target={item.url.startsWith('/') ? undefined : '_blank'}
                rel={item.url.startsWith('/') ? undefined : 'noopener noreferrer'}
                download={item.filename}
                onClick={stopDownloadsBlink}
              >
                <DownloadIcon size={15} />
                DOWNLOAD
              </a>
            </div>
          ))}
        </div>
      ) : (
        <div className="portal-inner-card portal-inline">
          <p className="section-lead" style={{ fontSize: '0.9375rem', margin: 0 }}>
            Loading installers for your active pass…
          </p>
          <button type="button" className="btn btn-bronze" onClick={onRefresh}>
            LOAD DOWNLOADS
          </button>
        </div>
      )}
    </>
  );
};
