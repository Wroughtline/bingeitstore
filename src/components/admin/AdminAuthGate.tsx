import React, { useEffect, useState } from 'react';
import {
  completeAdminEmailLinkSignIn,
  getCurrentFirebaseToken,
  signInWithGoogle,
} from '../../lib/firebase';
import {
  approveAdminChallenge,
  claimAdminChallenge,
  inspectAdminChallenge,
  startAdminChallenge,
  type AdminChallengeInspect,
  type AdminChallengeStart,
  type AdminSessionStatus,
} from '../../lib/storeApi';
import { LockIcon, ShieldIcon } from '../Icons';

interface ApprovalParams {
  challengeId: string;
  nonce: string;
  approverTag?: string;
  rawUrl: string;
  isEmailLink: boolean;
}

function formatSessionWindow(ttlSec?: number): string {
  const secs = Number(ttlSec || 604800);
  if (secs >= 86400 && secs % 86400 === 0) {
    const days = secs / 86400;
    return `${days} ${days === 1 ? 'DAY' : 'DAYS'}`;
  }
  if (secs >= 3600 && secs % 3600 === 0) {
    const hrs = secs / 3600;
    return `${hrs} ${hrs === 1 ? 'HOUR' : 'HOURS'}`;
  }
  const mins = Math.max(1, Math.round(secs / 60));
  return `${mins} ${mins === 1 ? 'MINUTE' : 'MINUTES'}`;
}

interface AdminAuthGateProps {
  approvalParams: ApprovalParams | null;
  adminStatus: AdminSessionStatus | null;
  checkingAuth: boolean;
  onSessionClaimed: () => Promise<void>;
}

export const AdminAuthGate: React.FC<AdminAuthGateProps> = ({
  approvalParams,
  adminStatus,
  checkingAuth,
  onSessionClaimed,
}) => {
  const [secretInput, setSecretInput] = useState('');
  const [selectedApprover, setSelectedApprover] = useState<string>('all');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [pendingChallenge, setPendingChallenge] = useState<AdminChallengeStart | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const [inspectInfo, setInspectInfo] = useState<AdminChallengeInspect | null>(null);
  const [inspectError, setInspectError] = useState('');
  const [approvingBusy, setApprovingBusy] = useState(false);
  const [approvedDone, setApprovedDone] = useState(false);

  useEffect(() => {
    if (!approvalParams) return;
    inspectAdminChallenge(approvalParams.challengeId, approvalParams.nonce, approvalParams.approverTag || '')
      .then((info) => setInspectInfo(info))
      .catch((err) => {
        setInspectError(err instanceof Error ? err.message : 'Invalid or expired verification link.');
      });
  }, [approvalParams]);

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
          await onSessionClaimed();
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
  }, [pendingChallenge, onSessionClaimed]);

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
      const targetChoice = (adminStatus?.approverOptions && adminStatus.approverOptions.length > 1)
        ? selectedApprover
        : undefined;
      const ch = await startAdminChallenge(cleaned, targetChoice);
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

  const formatClock = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  if (approvalParams) {
    return (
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
            <strong>APPROVED FOR {formatSessionWindow(inspectInfo?.sessionTtlSec ?? adminStatus?.sessionTtlSec)}</strong>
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
    );
  }

  if (checkingAuth && !adminStatus) {
    return (
      <div className="passgen-card">
        <p style={{ margin: 0, color: 'var(--muted)' }}>Checking 2FA admin session…</p>
      </div>
    );
  }

  return (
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
            Passcode alone cannot unlock this console. After passcode check, a single-use approval email is sent to{' '}
            <strong>{adminStatus?.approverMasked || 'authorized owner email'}</strong>{' '}
            (unlocks session for <strong>{formatSessionWindow(adminStatus?.sessionTtlSec).toLowerCase()}</strong>).
          </p>
          <form onSubmit={handleStart2FA}>
            {adminStatus?.approverOptions && adminStatus.approverOptions.length > 1 ? (
              <div className="field">
                <label>Verification Email Recipient</label>
                <div className="admin-tabs-bar" role="radiogroup" aria-label="Select verification inbox" style={{ marginBottom: 4 }}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedApprover === 'all'}
                    className={`tab-btn ${selectedApprover === 'all' ? 'tab-btn-active' : ''}`}
                    onClick={() => setSelectedApprover('all')}
                    disabled={authBusy}
                  >
                    Both Emails
                  </button>
                  {adminStatus.approverOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selectedApprover === opt.id}
                      className={`tab-btn ${selectedApprover === opt.id ? 'tab-btn-active' : ''}`}
                      onClick={() => setSelectedApprover(opt.id)}
                      disabled={authBusy}
                    >
                      {opt.masked}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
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
  );
};
