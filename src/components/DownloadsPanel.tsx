import React, { useState } from 'react';
import type { AuthSession } from '../lib/firebase';
import type { DownloadArtifact, LicenseRecord } from '../lib/storeApi';
import { CheckIcon, CopyIcon, DownloadIcon, LockIcon, PlatformIcon } from './Icons';

interface DownloadsPanelProps {
  session: AuthSession | null;
  loading: boolean;
  license: LicenseRecord | null;
  artifacts: DownloadArtifact[];
  error: string;
  offerDays?: number;
  offerActive?: boolean;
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
  onRequestAuth,
  onClaimOffer,
  onOpenDashboard,
  onRefresh,
  onRedeemCode,
}) => {
  const [copied, setCopied] = useState(false);
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [redeemInput, setRedeemInput] = useState('');
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemError, setRedeemError] = useState('');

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

  async function copyKey() {
    if (!license?.licenseKey) return;
    try {
      await navigator.clipboard.writeText(license.licenseKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = license.licenseKey;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } catch {
        // Clipboard access blocked in current context
      }
    }
  }

  if (!session) {
    return (
      <div className="portal-box portal-inline">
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
        <button type="button" className="btn btn-gradient" onClick={onRequestAuth}>
          SIGN IN
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="portal-box" aria-live="polite">
        <p className="section-lead" style={{ fontSize: '0.9375rem' }}>
          Checking license for {session.email}…
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="portal-box portal-inline">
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
      <div className="portal-box">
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
                ? `Claim the free ${offerDays}-day launch pass (Dec 1–15, 2026) or redeem an activation key to download builds.`
                : 'Track invites in your Dashboard or redeem an activation pass key to download builds.'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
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
    <div className="portal-box">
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

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="key-box">
            <span>{license.licenseKey}</span>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              aria-label={copied ? 'License key copied' : 'Copy license key'}
              onClick={copyKey}
            >
              {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
            </button>
          </div>
          <button type="button" className="btn btn-bronze btn-sm" onClick={onOpenDashboard}>
            DASHBOARD &amp; REFERRALS
          </button>
        </div>
      </div>

      <div className="downloads-grid">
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
    </div>
  );
};
