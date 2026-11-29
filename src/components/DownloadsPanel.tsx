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
  onRequestAuth: () => void;
  onChoosePlan: () => void;
  onRefresh: () => void;
}

export const DownloadsPanel: React.FC<DownloadsPanelProps> = ({
  session,
  loading,
  license,
  artifacts,
  error,
  onRequestAuth,
  onChoosePlan,
  onRefresh,
}) => {
  const [copied, setCopied] = useState(false);

  async function copyKey() {
    if (!license?.licenseKey) return;
    await navigator.clipboard.writeText(license.licenseKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  if (!session) {
    return (
      <div className="portal-box">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <LockIcon size={20} />
          <h3 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 700, letterSpacing: '0.12em' }}>
            SIGN IN REQUIRED FOR INSTALLERS
          </h3>
        </div>
        <p className="section-lead" style={{ marginBottom: 22, fontSize: '1rem' }}>
          Downloads and license activation are bound to your Firebase account. Sign in first, then complete checkout to unlock signed macOS, Windows, and Android binaries.
        </p>
        <button type="button" className="btn btn-gradient" onClick={onRequestAuth}>
          SIGN IN TO CONTINUE
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="portal-box" aria-live="polite">
        <p className="section-lead" style={{ fontSize: '1rem' }}>
          Verifying license status for {session.email}…
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="portal-box">
        <div className="alert alert-error" role="alert">
          {error}
        </div>
        <button type="button" className="btn btn-glass" onClick={onRefresh}>
          RETRY CHECK
        </button>
      </div>
    );
  }

  if (!license || license.status !== 'active') {
    return (
      <div className="portal-box">
        <div className="license-bar" style={{ borderBottom: 'none', marginBottom: 0, paddingBottom: 0 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 700, letterSpacing: '0.12em' }}>
                NO ACTIVE LICENSE YET
              </h3>
              <span className="pill">{session.email}</span>
            </div>
            <p className="section-lead" style={{ fontSize: '1rem' }}>
              Purchase a 1-year pass (₹69/yr) to unlock installers and sign in inside the macOS, Windows, and Android apps.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-glass" onClick={onRefresh}>
              REFRESH STATUS
            </button>
            <button type="button" className="btn btn-gradient" onClick={onChoosePlan}>
              PURCHASE PASS
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="portal-box">
      <div className="license-bar">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 700, letterSpacing: '0.12em' }}>
              {license.planName}
            </h3>
            <span className="pill pill-ok">
              <CheckIcon size={13} />
              ACTIVE
            </span>
          </div>
          <p className="section-lead" style={{ fontSize: '0.95rem' }}>
            Open NetMirror on macOS, Windows, or Android and sign in with <strong style={{ color: '#FFFFFF', fontWeight: 700 }}>{session.email}</strong>
            {license.expiresAt ? ` · valid through ${new Date(license.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}.
          </p>
        </div>

        <div className="key-box">
          <span>{license.licenseKey}</span>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 30, height: 30 }}
            aria-label="Copy license key"
            onClick={copyKey}
          >
            {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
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
              rel={item.url.startsWith('/') ? undefined : 'noreferrer'}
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
