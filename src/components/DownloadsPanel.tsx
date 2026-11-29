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
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
          <LockIcon size={20} />
          <h3 style={{ margin: 0, fontSize: 18 }}>Sign in required for installers</h3>
        </div>
        <p className="section-sub" style={{ marginBottom: 20 }}>
          Downloads and license activation are tied to your NetMirror account. Sign in first, then complete checkout to unlock installers.
        </p>
        <button type="button" className="btn btn-primary" onClick={onRequestAuth}>
          Sign In to Continue
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="portal-box" aria-live="polite">
        <p className="section-sub">Checking license status for {session.email}…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="portal-box">
        <div className="alert alert-error" role="alert">
          {error}
        </div>
        <button type="button" className="btn btn-secondary" onClick={onRefresh}>
          Retry Check
        </button>
      </div>
    );
  }

  if (!license || license.status !== 'active') {
    return (
      <div className="portal-box">
        <div className="license-bar" style={{ borderBottom: 'none', marginBottom: 0, paddingBottom: 0 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
              <h3 style={{ margin: 0, fontSize: 18 }}>No active license yet</h3>
              <span className="pill">{session.email}</span>
            </div>
            <p className="section-sub">
              Purchase a Personal or Pro license to unlock downloads and sign in inside the macOS, Windows, and Android apps.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn btn-ghost" onClick={onRefresh}>
              Refresh Status
            </button>
            <button type="button" className="btn btn-primary" onClick={onChoosePlan}>
              Purchase License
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: 18 }}>{license.planName}</h3>
            <span className="pill pill-ok">
              <CheckIcon size={13} />
              Active
            </span>
          </div>
          <p className="section-sub">
            Open NetMirror on macOS, Windows, or Android and sign in with <strong style={{ color: 'var(--ink)' }}>{session.email}</strong> to run the app
            {license.expiresAt ? ` · valid through ${new Date(license.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}.
          </p>
        </div>

        <div className="key-box">
          <span>{license.licenseKey}</span>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28 }}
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
              className="btn btn-secondary"
              href={item.url}
              target={item.url.startsWith('/') ? undefined : '_blank'}
              rel={item.url.startsWith('/') ? undefined : 'noreferrer'}
              download={item.filename}
            >
              <DownloadIcon size={15} />
              Download
            </a>
          </div>
        ))}
      </div>
    </div>
  );
};
