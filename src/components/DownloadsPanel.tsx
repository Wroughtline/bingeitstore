import React, { useRef, useState } from 'react';
import type { AuthSession } from '../lib/firebase';
import type { DownloadArtifact, LicenseRecord } from '../lib/storeApi';
import { usePathHighlight } from '../lib/usePathHighlight';
import { CheckIcon, DownloadIcon, LockIcon, PlatformIcon } from './Icons';

interface DownloadsPanelProps {
  session: AuthSession | null;
  loading: boolean;
  license: LicenseRecord | null;
  artifacts: DownloadArtifact[];
  error: string;
  offerDays?: number;
  offerActive?: boolean;
  offerWindowLabel?: string;
  downloadHighlightKey?: number;
  onRequestAuth: () => void;
  onClaimOffer: () => void;
  onOpenDashboard: () => void;
  onRefresh: () => void;
  onRedeemCode?: (code: string) => Promise<void>;
}

export const DownloadsPanel: React.FC<DownloadsPanelProps> = ({
  session,
  loading,
  license,
  artifacts,
  error,
  offerDays = 15,
  offerActive = true,
  offerWindowLabel = 'Dec 1 – Dec 31, 2026',
  downloadHighlightKey = 0,
  onRequestAuth,
  onClaimOffer,
  onOpenDashboard,
  onRefresh,
  onRedeemCode,
}) => {
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [redeemInput, setRedeemInput] = useState('');
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemError, setRedeemError] = useState('');
  const gridRef = useRef<HTMLDivElement>(null);
  const { blinking: downloadsBlinking, stopBlinking: stopDownloadsBlink } = usePathHighlight(
    gridRef,
    downloadHighlightKey,
    Boolean(session && license?.status === 'active' && artifacts.length > 0)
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

  if (!license || license.status !== 'active') {
    return (
      <div className="portal-inner-card">
        <div className="portal-inline" style={{ width: '100%' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, letterSpacing: '0.12em' }}>
                NO ACTIVE PASS
              </h3>
              <span className="pill">{session.email}</span>
            </div>
            <p className="section-lead" style={{ fontSize: '0.9375rem' }}>
              {offerActive
                ? `Claim the free ${offerDays}-day launch pass (${offerWindowLabel}) or redeem an activation key to download builds.`
                : 'Track invites in your Dashboard or redeem an activation pass key to download builds.'}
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
            <button type="button" className="btn btn-bronze" onClick={onClaimOffer}>
              {offerActive ? `CLAIM FREE ${offerDays}D PASS` : 'VIEW PASS OPTIONS'}
            </button>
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
              {license.planName}
            </h3>
            <span className="pill pill-ok">
              <CheckIcon size={13} />
              ACTIVE
            </span>
          </div>
          <p className="section-lead" style={{ fontSize: '0.9rem' }}>
            Signed in as <strong style={{ color: '#FFFFFF', fontWeight: 700 }}>{session.email}</strong>
            {license.expiresAt ? ` · valid through ${new Date(license.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}.
          </p>
        </div>
      </div>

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
    </>
  );
};
