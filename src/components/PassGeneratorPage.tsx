import React, { useCallback, useEffect, useState } from 'react';
import {
  completeAdminEmailLinkSignIn,
  getCurrentFirebaseToken,
  isAdminApprovalEmailLink,
  signInWithGoogle,
  type AuthSession,
} from '../lib/firebase';
import {
  approveAdminChallenge,
  claimAdminChallenge,
  fetchAdminSession,
  generateAdminPasses,
  grantAdminPass,
  inspectAdminChallenge,
  listAdminPasses,
  logoutAdminSession,
  revokeAdminPass,
  startAdminChallenge,
  type AdminChallengeInspect,
  type AdminChallengeStart,
  type AdminSessionStatus,
  type PassCodeRecord,
} from '../lib/storeApi';
import { CheckIcon, CopyIcon, LockIcon, ShieldIcon } from './Icons';

interface PassGeneratorPageProps {
  session: AuthSession | null;
  onBackHome: () => void;
  onSelfPassGranted: () => void;
}

const DURATION_OPTIONS = [
  { label: '7D', days: 7 },
  { label: '30D', days: 30 },
  { label: '90D', days: 90 },
  { label: '1 YR', days: 365 },
];

export const PassGeneratorPage: React.FC<PassGeneratorPageProps> = ({
  session,
  onBackHome,
  onSelfPassGranted,
}) => {
  // Capture incoming email-link 2FA approval parameters once on mount and strip sensitive tokens from URL bar
  const [approvalParams] = useState<{
    challengeId: string;
    nonce: string;
    rawUrl: string;
    isEmailLink: boolean;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    const sp = new URLSearchParams(window.location.search);
    const approveId = sp.get('approve')?.trim() || '';
    const nonce = sp.get('nonce')?.trim() || '';
    if (!approveId || !nonce) return null;
    const rawUrl = window.location.href;
    const isEmailLink = isAdminApprovalEmailLink(rawUrl);
    return { challengeId: approveId, nonce, rawUrl, isEmailLink };
  });

  useEffect(() => {
    if (approvalParams && typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState({}, '', '/pass-gen');
    }
  }, [approvalParams]);

  const [adminStatus, setAdminStatus] = useState<AdminSessionStatus | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [secretInput, setSecretInput] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [pendingChallenge, setPendingChallenge] = useState<AdminChallengeStart | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  // Email-link approver screen state
  const [inspectInfo, setInspectInfo] = useState<AdminChallengeInspect | null>(null);
  const [inspectError, setInspectError] = useState('');
  const [approvingBusy, setApprovingBusy] = useState(false);
  const [approvedDone, setApprovedDone] = useState(false);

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

  const refreshAdminState = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const status = await fetchAdminSession();
      setAdminStatus(status);
      if (status.authorized) {
        const list = await listAdminPasses().catch(() => ({ passes: [] }));
        setRecentPasses(list.passes || []);
      } else {
        setRecentPasses([]);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not verify admin session.');
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    refreshAdminState();
  }, [refreshAdminState]);

  // If landed via email 2FA approval link, load request metadata
  useEffect(() => {
    if (!approvalParams) return;
    inspectAdminChallenge(approvalParams.challengeId, approvalParams.nonce)
      .then((info) => setInspectInfo(info))
      .catch((err) => {
        setInspectError(err instanceof Error ? err.message : 'Invalid or expired verification link.');
      });
  }, [approvalParams]);

  // Countdown timer & polling when waiting for Gmail approval
  useEffect(() => {
    if (!pendingChallenge) return;
    const updateTimer = () => {
      const rem = Math.max(0, Math.ceil((pendingChallenge.expiresAtMs - Date.now()) / 1000));
      setSecondsLeft(rem);
      if (rem === 0) {
        setPendingChallenge(null);
        setAuthError('2FA approval timed out. Enter passcode again to request a new link.');
      }
    };
    updateTimer();
    const timerInt = setInterval(updateTimer, 1000);

    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await claimAdminChallenge(pendingChallenge.challengeId, pendingChallenge.pollToken);
        if (res.status === 'claimed' && res.authorized) {
          setPendingChallenge(null);
          setSecretInput('');
          setAuthError('');
          await refreshAdminState();
        }
      } catch (err) {
        if (!cancelled) {
          setPendingChallenge(null);
          setAuthError(err instanceof Error ? err.message : '2FA claim failed.');
        }
      }
    };
    const pollInt = setInterval(poll, 2500);
    return () => {
      cancelled = true;
      clearInterval(timerInt);
      clearInterval(pollInt);
    };
  }, [pendingChallenge, refreshAdminState]);

  async function handleStart2FA(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = secretInput.trim();
    if (!cleaned) {
      setAuthError('Enter your owner passcode.');
      return;
    }
    setAuthError('');
    setAuthBusy(true);
    try {
      const ch = await startAdminChallenge(cleaned);
      setPendingChallenge(ch);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not send 2FA verification.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleApproveViaEmailLink() {
    if (!approvalParams || !inspectInfo) return;
    setInspectError('');
    setApprovingBusy(true);
    try {
      let idToken = '';
      if (approvalParams.isEmailLink) {
        idToken = await completeAdminEmailLinkSignIn(inspectInfo.approverEmail, approvalParams.rawUrl);
      } else {
        await signInWithGoogle();
        throw new Error('Google account updated — click Approve once more to finalize verification.');
      }
      await approveAdminChallenge(idToken, approvalParams.challengeId, approvalParams.nonce);
      setApprovedDone(true);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Could not verify email approval.');
    } finally {
      setApprovingBusy(false);
    }
  }

  async function handleApproveViaGoogleReauth() {
    if (!approvalParams || !inspectInfo) return;
    setInspectError('');
    setApprovingBusy(true);
    try {
      await signInWithGoogle();
      const freshToken = await getCurrentFirebaseToken(true);
      await approveAdminChallenge(freshToken, approvalParams.challengeId, approvalParams.nonce);
      setApprovedDone(true);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Google approval failed.');
    } finally {
      setApprovingBusy(false);
    }
  }

  async function handleLock() {
    await logoutAdminSession().catch(() => {});
    setPendingChallenge(null);
    setSecretInput('');
    setRecentPasses([]);
    await refreshAdminState();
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
      const res = await grantAdminPass({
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
      await generateAdminPasses({
        durationDays: mintDays,
        count: mintCount,
        note: mintNote.trim() || undefined,
      });
      setMintNote('');
      const list = await listAdminPasses();
      setRecentPasses(list.passes || []);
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
      const list = await listAdminPasses();
      setRecentPasses(list.passes || []);
    } catch (err) {
      setMintError(err instanceof Error ? err.message : 'Could not revoke pass key.');
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://bingeitstore.vercel.app';
  const formatClock = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  return (
    <section className="legal-shell">
      <div className="container legal-container">
        <div className="legal-topbar">
          <button type="button" className="btn btn-glass btn-sm" onClick={onBackHome}>
            ← BACK TO BINGEIT
          </button>
          <span className="legal-pill">
            <ShieldIcon size={13} />
            DB: {adminStatus?.projectId || 'CONNECTING'} · 2FA PROTECTED
          </span>
        </div>

        <div className="legal-document">
          <header className="legal-doc-header">
            <span className="legal-kicker">OWNER CONSOLE · 2FA EMAIL APPROVAL · NOT INDEXED</span>
            <h1 className="legal-title">BINGEIT PASS GENERATOR</h1>
            <p className="legal-lead" style={{ marginBottom: 0 }}>
              Protected by owner passcode + email verification to {adminStatus?.approverMasked || 'mo***@gmail.com'}.
            </p>
          </header>

          {approvalParams ? (
            <div className="passgen-card" style={{ maxWidth: 560 }}>
              <h2 className="passgen-card-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <ShieldIcon size={18} />
                ADMIN 2FA APPROVAL REQUEST
              </h2>

              {inspectError && (
                <div className="alert alert-error" role="alert">
                  {inspectError}
                </div>
              )}

              {approvedDone ? (
                <div className="alert alert-ok" role="status">
                  <strong>APPROVED FOR 30 MINUTES</strong>
                  <div style={{ marginTop: 4 }}>
                    Return to the browser tab where you requested access — it unlocks automatically within 2–3 seconds.
                  </div>
                </div>
              ) : inspectInfo ? (
                <>
                  <p className="passgen-card-desc">
                    Approve access only if you just submitted your passcode:
                  </p>
                  <div className="pass-row" style={{ marginBottom: 16 }}>
                    <div>
                      <div className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
                        {inspectInfo.requesterUaSummary} · IP {inspectInfo.requesterIpMasked}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                        Requested {new Date(inspectInfo.createdAtMs).toLocaleTimeString('en-IN')} · Approver {inspectInfo.approverEmail}
                      </div>
                    </div>
                    <span className="pill">{inspectInfo.status.toUpperCase()}</span>
                  </div>

                  {inspectInfo.status === 'pending' ? (
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      {approvalParams.isEmailLink ? (
                        <button
                          type="button"
                          className="btn btn-gradient"
                          onClick={handleApproveViaEmailLink}
                          disabled={approvingBusy}
                        >
                          {approvingBusy ? 'VERIFYING EMAIL…' : 'APPROVE ADMIN LOGIN'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-gradient"
                          onClick={handleApproveViaGoogleReauth}
                          disabled={approvingBusy}
                        >
                          {approvingBusy ? 'VERIFYING GOOGLE…' : 'VERIFY & APPROVE WITH GOOGLE'}
                        </button>
                      )}
                    </div>
                  ) : (
                    <p style={{ margin: 0, color: 'var(--muted)' }}>
                      This 2FA request has already been {inspectInfo.status}.
                    </p>
                  )}
                </>
              ) : !inspectError ? (
                <p style={{ margin: 0, color: 'var(--muted)' }}>Verifying approval request…</p>
              ) : null}
            </div>
          ) : checkingAuth && !adminStatus ? (
            <div className="passgen-card">
              <p style={{ margin: 0, color: 'var(--muted)' }}>Checking 2FA admin session…</p>
            </div>
          ) : !adminStatus?.authorized ? (
            <div className="passgen-card" style={{ maxWidth: 560 }}>
              <h2 className="passgen-card-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <LockIcon size={18} />
                {pendingChallenge ? 'STEP 2 · APPROVE IN GMAIL' : 'STEP 1 · OWNER PASSCODE + EMAIL 2FA'}
              </h2>

              {authError && (
                <div className="alert alert-error" role="alert">
                  {authError}
                </div>
              )}

              {pendingChallenge ? (
                <>
                  <div className="alert alert-info" role="status">
                    Verification link sent to <strong>{pendingChallenge.approverMasked}</strong>. Open your Gmail inbox (or Spam) and click the verification link to approve. This screen unlocks automatically.
                  </div>
                  <div className="pass-row" style={{ marginBottom: 16 }}>
                    <span className="mono tabular-nums" style={{ fontSize: 13 }}>
                      EXPIRES IN {formatClock(secondsLeft)}
                    </span>
                    <span className="pill">WAITING APPROVAL</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-glass"
                    onClick={() => {
                      setPendingChallenge(null);
                      setAuthError('');
                    }}
                  >
                    CANCEL / SEND AGAIN
                  </button>
                </>
              ) : (
                <>
                  <p className="passgen-card-desc">
                    Passcode alone cannot unlock this console. After passcode check, a single-use approval email is sent to <strong>{adminStatus?.approverMasked || 'mo***@gmail.com'}</strong>.
                  </p>
                  <form onSubmit={handleStart2FA}>
                    <div className="field">
                      <label htmlFor="admin-secret-input">Owner Passcode (Factor 1)</label>
                      <input
                        id="admin-secret-input"
                        className="input"
                        type="password"
                        autoComplete="current-password"
                        value={secretInput}
                        onChange={(e) => setSecretInput(e.target.value)}
                        placeholder="Enter owner passcode"
                        disabled={authBusy}
                      />
                    </div>
                    <button type="submit" className="btn btn-gradient" disabled={authBusy}>
                      {authBusy ? 'SENDING VERIFICATION EMAIL…' : 'SEND 2FA VERIFICATION TO MAIL'}
                    </button>
                  </form>
                </>
              )}
            </div>
          ) : (
            <div className="passgen-stack">
              <div className="portal-box portal-inline" style={{ padding: '16px 22px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span className="pill pill-ok">
                    <CheckIcon size={13} />
                    2FA VERIFIED ({adminStatus.email})
                  </span>
                  {adminStatus.expiresAtMs ? (
                    <span className="pill tabular-nums">
                      SESSION UNTIL {new Date(adminStatus.expiresAtMs).toLocaleTimeString('en-IN')}
                    </span>
                  ) : null}
                </div>
                <button type="button" className="btn btn-glass btn-sm" onClick={handleLock}>
                  LOCK SESSION
                </button>
              </div>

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
                    onClick={refreshAdminState}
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
                          <div>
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
