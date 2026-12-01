import React, { useState } from 'react';
import type { AuthSession } from '../../lib/firebase';
import {
  generateAdminPasses,
  grantAdminPass,
  revokeAdminPass,
  type PassCodeRecord,
} from '../../lib/storeApi';
import { CheckIcon, CopyIcon } from '../Icons';

const DURATION_OPTIONS = [
  { label: '7D', days: 7 },
  { label: '15D', days: 15 },
  { label: '30D', days: 30 },
  { label: '90D', days: 90 },
  { label: '1 YR', days: 365 },
];

interface AdminPassesTabProps {
  session: AuthSession | null;
  passes: PassCodeRecord[];
  onRefresh: () => Promise<void>;
  onSelfPassGranted: () => void;
}

export const AdminPassesTab: React.FC<AdminPassesTabProps> = ({
  session,
  passes,
  onRefresh,
  onSelfPassGranted,
}) => {
  const [grantEmail, setGrantEmail] = useState(session?.email || '');
  const [grantPassword, setGrantPassword] = useState('');
  const [grantDays, setGrantDays] = useState(15);
  const [grantDevices, setGrantDevices] = useState(3);
  const [grantBusy, setGrantBusy] = useState(false);
  const [grantError, setGrantError] = useState('');
  const [grantResult, setGrantResult] = useState<{
    status: 'active' | 'pending';
    email: string;
    licenseKey?: string;
    expiresAt?: string;
    createdAccount?: boolean;
    message?: string;
  } | null>(null);

  const [mintDays, setMintDays] = useState(15);
  const [mintCount, setMintCount] = useState(1);
  const [mintNote, setMintNote] = useState('');
  const [mintBusy, setMintBusy] = useState(false);
  const [mintError, setMintError] = useState('');
  const [passFilter, setPassFilter] = useState<'all' | 'unused' | 'redeemed' | 'revoked'>('all');
  const [copiedKey, setCopiedKey] = useState('');

  async function copyText(text: string, marker: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(marker);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore
    }
  }

  async function handleGrantPass(e: React.FormEvent) {
    e.preventDefault();
    setGrantError('');
    setGrantResult(null);
    const email = grantEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      setGrantError('Enter a valid account email.');
      return;
    }
    setGrantBusy(true);
    try {
      const res = await grantAdminPass({
        email,
        password: grantPassword || undefined,
        durationDays: grantDays,
        maxDevices: grantDevices,
        planName: grantDays === 15 ? '15-Day Launch Pass' : undefined,
      });
      setGrantResult({
        status: res.status,
        email: res.email,
        licenseKey: res.license?.licenseKey || res.licenseKey,
        expiresAt: res.license?.expiresAt,
        createdAccount: res.createdAccount,
        message: res.message,
      });
      setGrantPassword('');
      if (session?.email && session.email.toLowerCase() === res.email.toLowerCase()) {
        onSelfPassGranted();
      }
      await onRefresh();
    } catch (err) {
      setGrantError(err instanceof Error ? err.message : 'Could not grant pass.');
    } finally {
      setGrantBusy(false);
    }
  }

  async function handleMintPass(e: React.FormEvent) {
    e.preventDefault();
    setMintError('');
    setMintBusy(true);
    try {
      await generateAdminPasses({
        durationDays: mintDays,
        count: mintCount,
        planName: mintDays === 15 ? '15-Day Launch Pass' : undefined,
        note: mintNote.trim() || undefined,
      });
      setMintNote('');
      await onRefresh();
    } catch (err) {
      setMintError(err instanceof Error ? err.message : 'Could not generate pass key.');
    } finally {
      setMintBusy(false);
    }
  }

  async function handleRevoke(code: string) {
    setMintError('');
    try {
      await revokeAdminPass(code);
      await onRefresh();
    } catch (err) {
      setMintError(err instanceof Error ? err.message : 'Could not revoke pass key.');
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://bingeitstore.vercel.app';
  const filteredPasses = passes.filter((p) => passFilter === 'all' || p.status === passFilter);
  const unusedKeys = filteredPasses.filter((p) => p.status === 'unused').map((p) => p.code);

  return (
    <div className="passgen-stack">
      <div className="passgen-grid">
        <form className="passgen-card" onSubmit={handleGrantPass}>
          <h2 className="passgen-card-title">1 · ACTIVATE PASS FOR ACCOUNT</h2>
          <p className="passgen-card-desc">
            Grants a pass directly inside Firestore <code style={{ color: '#fff' }}>licenses/{'{uid}'}</code> so Web Store and native apps unlock immediately.
          </p>

          <div className="field">
            <label htmlFor="grant-email">Account Email</label>
            <input
              id="grant-email"
              className="input"
              type="email"
              value={grantEmail}
              onChange={(e) => setGrantEmail(e.target.value)}
              placeholder="user@example.com"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="grant-password">Create Account Password (optional)</label>
            <input
              id="grant-password"
              className="input"
              type="password"
              value={grantPassword}
              onChange={(e) => setGrantPassword(e.target.value)}
              placeholder="Leave blank if account already exists"
              minLength={6}
              maxLength={128}
            />
          </div>

          <div className="field">
            <label>Duration &amp; Devices</label>
            <div className="passgen-pills">
              {DURATION_OPTIONS.map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  className={`tab-btn ${grantDays === opt.days ? 'tab-btn-active' : ''}`}
                  onClick={() => setGrantDays(opt.days)}
                >
                  {opt.label}
                </button>
              ))}
              <select
                aria-label="Max devices"
                className="input"
                style={{ width: 'auto', minHeight: 38, padding: '6px 12px' }}
                value={grantDevices}
                onChange={(e) => setGrantDevices(Number(e.target.value))}
              >
                <option value={1}>1 Device</option>
                <option value={3}>3 Devices</option>
                <option value={5}>5 Devices</option>
              </select>
            </div>
          </div>

          {grantError && <div className="alert alert-error" role="alert">{grantError}</div>}

          {grantResult && (
            <div className="alert alert-ok" role="status">
              <div>
                <strong>{grantResult.status === 'active' ? 'ACTIVE IN FIRESTORE' : 'PENDING SIGN-IN'}</strong> ·{' '}
                {grantResult.email}
                {grantResult.createdAccount ? ' (new Firebase account created)' : ''}
              </div>
              {grantResult.licenseKey && (
                <div className="mono" style={{ marginTop: 6, fontSize: 12 }}>
                  KEY: {grantResult.licenseKey}
                  {grantResult.expiresAt ? ` · EXP: ${new Date(grantResult.expiresAt).toLocaleDateString('en-IN')}` : ''}
                </div>
              )}
              {grantResult.message && <div style={{ marginTop: 4 }}>{grantResult.message}</div>}
            </div>
          )}

          <button type="submit" className="btn btn-gradient" style={{ width: '100%' }} disabled={grantBusy}>
            {grantBusy ? 'PROVISIONING…' : `ACTIVATE ${grantDays}-DAY PASS`}
          </button>
        </form>

        <form className="passgen-card" onSubmit={handleMintPass}>
          <h2 className="passgen-card-title">2 · GENERATE REDEEMABLE PASS KEY</h2>
          <p className="passgen-card-desc">
            Creates single-use <code style={{ color: '#fff' }}>BI-XXXX-XXXX-XXXX-XXXX</code> keys stored in Firestore <code style={{ color: '#fff' }}>passCodes</code> for store redemption.
          </p>

          <div className="field">
            <label>Pass Validity</label>
            <div className="passgen-pills">
              {DURATION_OPTIONS.map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  className={`tab-btn ${mintDays === opt.days ? 'tab-btn-active' : ''}`}
                  onClick={() => setMintDays(opt.days)}
                >
                  {opt.label}
                </button>
              ))}
              <select
                aria-label="Key count"
                className="input"
                style={{ width: 'auto', minHeight: 38, padding: '6px 12px' }}
                value={mintCount}
                onChange={(e) => setMintCount(Number(e.target.value))}
              >
                <option value={1}>1 Key</option>
                <option value={3}>3 Keys</option>
                <option value={5}>5 Keys</option>
                <option value={10}>10 Keys</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="mint-note">Label / Recipient Note (optional)</label>
            <input
              id="mint-note"
              className="input"
              type="text"
              maxLength={140}
              value={mintNote}
              onChange={(e) => setMintNote(e.target.value)}
              placeholder="e.g. Dec launch invite / Reviewer pass"
            />
          </div>

          {mintError && <div className="alert alert-error" role="alert">{mintError}</div>}

          <button type="submit" className="btn btn-gradient" style={{ width: '100%' }} disabled={mintBusy}>
            {mintBusy ? 'GENERATING…' : `GENERATE ${mintCount > 1 ? `${mintCount} PASS KEYS` : 'PASS KEY'}`}
          </button>
        </form>
      </div>

      <div className="passgen-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          <h2 className="passgen-card-title" style={{ margin: 0 }}>ISSUED PASS KEYS ({filteredPasses.length})</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {(['all', 'unused', 'redeemed', 'revoked'] as const).map((f) => (
              <button
                key={f}
                type="button"
                className={`tab-btn ${passFilter === f ? 'tab-btn-active' : ''}`}
                onClick={() => setPassFilter(f)}
              >
                {f.toUpperCase()}
              </button>
            ))}
            {unusedKeys.length > 1 && (
              <button
                type="button"
                className="btn btn-glass btn-sm"
                onClick={() => copyText(unusedKeys.join('\n'), 'batch')}
              >
                {copiedKey === 'batch' ? 'COPIED ALL' : `COPY ${unusedKeys.length} UNUSED`}
              </button>
            )}
            <button type="button" className="btn btn-glass btn-sm" onClick={onRefresh}>
              REFRESH LIST
            </button>
          </div>
        </div>

        {filteredPasses.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--muted)' }}>
            No pass keys match the selected status filter.
          </p>
        ) : (
          <div className="pass-list">
            {filteredPasses.map((item) => {
              const redeemUrl = `${origin}/?redeem=${encodeURIComponent(item.code)}`;
              return (
                <div className="pass-row" key={item.code}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="mono" style={{ fontWeight: 700, fontSize: 13 }}>{item.code}</span>
                      <span className={`pill ${item.status === 'unused' ? 'pill-ok' : item.status === 'revoked' ? 'pill-danger' : ''}`}>
                        {String(item.status || 'unknown').toUpperCase()}
                      </span>
                      <span className="pill tabular-nums">{item.durationDays}D</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                      {item.note ? `${item.note} · ` : ''}
                      {item.redeemedByEmail
                        ? `Redeemed by ${item.redeemedByEmail}`
                        : `Created ${item.createdAt ? new Date(item.createdAt).toLocaleString('en-IN') : ''}`}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-glass btn-sm"
                      onClick={() => copyText(item.code, `k:${item.code}`)}
                    >
                      {copiedKey === `k:${item.code}` ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                      {copiedKey === `k:${item.code}` ? 'COPIED' : 'KEY'}
                    </button>
                    {item.status === 'unused' && (
                      <>
                        <button
                          type="button"
                          className="btn btn-glass btn-sm"
                          onClick={() => copyText(redeemUrl, `u:${item.code}`)}
                        >
                          {copiedKey === `u:${item.code}` ? 'LINK COPIED' : 'REDEEM LINK'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-nav-plain btn-sm"
                          onClick={() => handleRevoke(item.code)}
                        >
                          REVOKE
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
