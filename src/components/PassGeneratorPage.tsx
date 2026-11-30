import React, { useCallback, useEffect, useState } from 'react';
import type { AuthSession } from '../lib/firebase';
import {
  fetchAdminSession,
  generateAdminPasses,
  grantAdminPass,
  listAdminPasses,
  revokeAdminPass,
  type AdminSessionStatus,
  type PassCodeRecord,
} from '../lib/storeApi';
import { CheckIcon, CopyIcon, LockIcon, ShieldIcon } from './Icons';

interface PassGeneratorPageProps {
  session: AuthSession | null;
  onBackHome: () => void;
  onRequestAuth: () => void;
  onSelfPassGranted: () => void;
}

const ADMIN_SECRET_STORAGE_KEY = 'bi_admin_secret_v1';
const DURATION_OPTIONS = [
  { label: '7D', days: 7 },
  { label: '30D', days: 30 },
  { label: '90D', days: 90 },
  { label: '1 YR', days: 365 },
];

export const PassGeneratorPage: React.FC<PassGeneratorPageProps> = ({
  session,
  onBackHome,
  onRequestAuth,
  onSelfPassGranted,
}) => {
  const [adminSecret, setAdminSecret] = useState<string>(() => {
    try {
      return sessionStorage.getItem(ADMIN_SECRET_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [secretInput, setSecretInput] = useState('');
  const [adminStatus, setAdminStatus] = useState<AdminSessionStatus | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authError, setAuthError] = useState('');

  // Direct account grant state
  const [grantEmail, setGrantEmail] = useState('');
  const [grantPassword, setGrantPassword] = useState('');
  const [grantDays, setGrantDays] = useState(365);
  const [grantDevices, setGrantDevices] = useState(3);
  const [grantBusy, setGrantBusy] = useState(false);
  const [grantError, setGrantError] = useState('');
  const [grantResult, setGrantResult] = useState<{
    status: 'active' | 'pending';
    email: string;
    uid?: string;
    licenseKey?: string;
    expiresAt?: string;
    createdAccount?: boolean;
    message?: string;
  } | null>(null);

  // Redeemable pass code state
  const [mintDays, setMintDays] = useState(365);
  const [mintCount, setMintCount] = useState(1);
  const [mintNote, setMintNote] = useState('');
  const [mintBusy, setMintBusy] = useState(false);
  const [mintError, setMintError] = useState('');
  const [recentPasses, setRecentPasses] = useState<PassCodeRecord[]>([]);
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    if (session?.email && !grantEmail) {
      setGrantEmail(session.email);
    }
  }, [session?.email, grantEmail]);

  const loadPasses = useCallback(async (activeSecret: string) => {
    try {
      const list = await listAdminPasses(session, activeSecret);
      setRecentPasses(list.passes || []);
    } catch {
      // Ignore list failures while auth check catches real errors
    }
  }, [session]);

  const verifyAccess = useCallback(async (secretCandidate: string, showInvalidError = false) => {
    setCheckingAuth(true);
    setAuthError('');
    try {
      const status = await fetchAdminSession(session, secretCandidate);
      setAdminStatus(status);
      if (status.authorized) {
        if (secretCandidate) {
          try {
            sessionStorage.setItem(ADMIN_SECRET_STORAGE_KEY, secretCandidate);
          } catch {
            // sessionStorage disabled
          }
          setAdminSecret(secretCandidate);
        }
        await loadPasses(secretCandidate);
      } else if (showInvalidError && secretCandidate) {
        setAuthError('Invalid owner passcode.');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not verify admin session.');
    } finally {
      setCheckingAuth(false);
    }
  }, [session, loadPasses]);

  useEffect(() => {
    verifyAccess(adminSecret, false);
  }, [verifyAccess, adminSecret]);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = secretInput.trim();
    if (!cleaned) {
      setAuthError('Enter your owner passcode.');
      return;
    }
    await verifyAccess(cleaned, true);
  }

  function handleLock() {
    try {
      sessionStorage.removeItem(ADMIN_SECRET_STORAGE_KEY);
    } catch {
      // ignore
    }
    setAdminSecret('');
    setSecretInput('');
    setRecentPasses([]);
    verifyAccess('', false);
  }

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
      const res = await grantAdminPass(session, adminSecret, {
        email,
        password: grantPassword || undefined,
        durationDays: grantDays,
        maxDevices: grantDevices,
      });
      setGrantResult({
        status: res.status,
        email: res.email,
        uid: res.uid,
        licenseKey: res.license?.licenseKey || res.licenseKey,
        expiresAt: res.license?.expiresAt,
        createdAccount: res.createdAccount,
        message: res.message,
      });
      setGrantPassword('');
      if (session?.email && session.email.toLowerCase() === res.email.toLowerCase()) {
        onSelfPassGranted();
      }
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
      await generateAdminPasses(session, adminSecret, {
        durationDays: mintDays,
        count: mintCount,
        note: mintNote.trim() || undefined,
      });
      setMintNote('');
      await loadPasses(adminSecret);
    } catch (err) {
      setMintError(err instanceof Error ? err.message : 'Could not generate pass key.');
    } finally {
      setMintBusy(false);
    }
  }

  async function handleRevoke(code: string) {
    setMintError('');
    try {
      await revokeAdminPass(session, adminSecret, code);
      await loadPasses(adminSecret);
    } catch (err) {
      setMintError(err instanceof Error ? err.message : 'Could not revoke pass key.');
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://bingeitstore.vercel.app';

  return (
    <section className="legal-shell">
      <div className="container legal-container">
        <div className="legal-topbar">
          <button type="button" className="btn btn-glass btn-sm" onClick={onBackHome}>
            ← BACK TO BINGEIT
          </button>
          <span className="legal-pill">
            <ShieldIcon size={13} />
            DB: {adminStatus?.projectId || 'CONNECTING'} · {adminStatus?.firestoreAdminConfigured ? 'FIRESTORE LIVE' : 'LOCAL MODE'}
          </span>
        </div>

        <div className="legal-document">
          <header className="legal-doc-header">
            <span className="legal-kicker">OWNER CONSOLE · NOT INDEXED</span>
            <h1 className="legal-title">BINGEIT PASS GENERATOR</h1>
            <p className="legal-lead" style={{ marginBottom: 0 }}>
              Provision accounts, issue redeemable pass keys, and write active licenses directly to Firestore ({adminStatus?.projectId || 'bingeit-79b35'}).
            </p>
          </header>

        {checkingAuth && !adminStatus ? (
          <div className="passgen-card">
            <p style={{ margin: 0, color: 'var(--muted)' }}>Checking admin access…</p>
          </div>
        ) : !adminStatus?.authorized ? (
          <div className="passgen-card" style={{ maxWidth: 520 }}>
            <h2 className="passgen-card-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <LockIcon size={18} />
              UNLOCK OWNER CONSOLE
            </h2>
            <p className="passgen-card-desc">
              Enter your configured <code style={{ color: '#fff' }}>ADMIN_PASS_SECRET</code> passcode, or sign in with an authorized Google owner account.
            </p>
            {authError && (
              <div className="alert alert-error" role="alert">
                {authError}
              </div>
            )}
            <form onSubmit={handleUnlock}>
              <div className="field">
                <label htmlFor="admin-secret-input">Owner Passcode</label>
                <input
                  id="admin-secret-input"
                  className="input"
                  type="password"
                  autoComplete="current-password"
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  placeholder="Enter admin secret"
                />
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="submit" className="btn btn-gradient">
                  UNLOCK CONSOLE
                </button>
                {!session && (
                  <button type="button" className="btn btn-glass" onClick={onRequestAuth}>
                    SIGN IN WITH ACCOUNT
                  </button>
                )}
              </div>
            </form>
          </div>
        ) : (
          <div className="passgen-stack">
            <div className="portal-box portal-inline" style={{ padding: '16px 22px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span className="pill pill-ok">
                  <CheckIcon size={13} />
                  AUTHORIZED ({adminStatus.method === 'verified_email' ? adminStatus.email : 'OWNER KEY'})
                </span>
                {session?.email && <span className="pill">SIGNED IN: {session.email}</span>}
              </div>
              {adminStatus.method === 'secret' && (
                <button type="button" className="btn btn-glass btn-sm" onClick={handleLock}>
                  LOCK CONSOLE
                </button>
              )}
            </div>

            <div className="passgen-grid">
              <form className="passgen-card" onSubmit={handleGrantPass}>
                <h2 className="passgen-card-title">1 · ACTIVATE PASS FOR ACCOUNT</h2>
                <p className="passgen-card-desc">
                  Grants a pass directly inside Firestore <code style={{ color: '#fff' }}>licenses/{'{uid}'}</code> so both the Web Store and macOS / Windows / Android apps unlock immediately.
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

                {grantError && (
                  <div className="alert alert-error" role="alert">
                    {grantError}
                  </div>
                )}

                {grantResult && (
                  <div className="alert alert-ok" role="status">
                    <div>
                      <strong>
                        {grantResult.status === 'active' ? 'ACTIVE IN FIRESTORE' : 'PENDING SIGN-IN'}
                      </strong>{' '}
                      · {grantResult.email}
                      {grantResult.createdAccount ? ' (new Firebase account created)' : ''}
                    </div>
                    {grantResult.licenseKey && (
                      <div className="mono" style={{ marginTop: 6, fontSize: 12 }}>
                        KEY: {grantResult.licenseKey}
                        {grantResult.expiresAt
                          ? ` · EXP: ${new Date(grantResult.expiresAt).toLocaleDateString('en-IN')}`
                          : ''}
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
                  Creates single-use <code style={{ color: '#fff' }}>BI-XXXX-XXXX-XXXX-XXXX</code> keys stored in Firestore <code style={{ color: '#fff' }}>passCodes</code> for redemption on the store.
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
                    placeholder="e.g. Owner test pass / Reviewer invite"
                  />
                </div>

                {mintError && (
                  <div className="alert alert-error" role="alert">
                    {mintError}
                  </div>
                )}

                <button type="submit" className="btn btn-gradient" style={{ width: '100%' }} disabled={mintBusy}>
                  {mintBusy ? 'GENERATING…' : `GENERATE ${mintCount > 1 ? `${mintCount} PASS KEYS` : 'PASS KEY'}`}
                </button>
              </form>
            </div>

            <div className="passgen-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
                <h2 className="passgen-card-title" style={{ margin: 0 }}>ISSUED PASS KEYS ({recentPasses.length})</h2>
                <button
                  type="button"
                  className="btn btn-glass btn-sm"
                  onClick={() => loadPasses(adminSecret)}
                >
                  REFRESH LIST
                </button>
              </div>

              {recentPasses.length === 0 ? (
                <p style={{ margin: 0, color: 'var(--muted)' }}>
                  No pass keys issued in this database yet. Generate one above.
                </p>
              ) : (
                <div className="pass-list">
                  {recentPasses.map((item) => {
                    const redeemUrl = `${origin}/?redeem=${encodeURIComponent(item.code)}`;
                    return (
                      <div className="pass-row" key={item.code}>
                        <div className="pass-row-main">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span className="mono" style={{ fontWeight: 700, fontSize: 13 }}>{item.code}</span>
                            <span className={`pill ${item.status === 'unused' ? 'pill-ok' : ''}`}>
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
        )}
        </div>
      </div>
    </section>
  );
};
