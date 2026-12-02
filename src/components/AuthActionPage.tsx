import React, { useEffect, useState } from 'react';
import {
  applyAuthActionCode,
  confirmResetPassword,
  verifyResetCode,
} from '../lib/firebase';
import { BingeWord, renderBingeWords } from './BingeWord';
import { CheckIcon, LockIcon, ShieldIcon } from './Icons';

interface AuthActionPageProps {
  onBackHome: () => void;
  onOpenSignIn: () => void;
}

interface ActionParams {
  mode: string;
  oobCode: string;
  apiKey: string;
  continueUrl: string;
  lang: string;
}

export const AuthActionPage: React.FC<AuthActionPageProps> = ({
  onBackHome,
  onOpenSignIn,
}) => {
  const [params] = useState<ActionParams>(() => {
    if (typeof window === 'undefined') {
      return { mode: '', oobCode: '', apiKey: '', continueUrl: '', lang: '' };
    }
    const sp = new URLSearchParams(window.location.search);
    return {
      mode: sp.get('mode')?.trim() || '',
      oobCode: sp.get('oobCode')?.trim() || '',
      apiKey: sp.get('apiKey')?.trim() || '',
      continueUrl: sp.get('continueUrl')?.trim() || '',
      lang: sp.get('lang')?.trim() || '',
    };
  });

  const [verifying, setVerifying] = useState(true);
  const [error, setError] = useState('');
  const [targetEmail, setTargetEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completedMessage, setCompletedMessage] = useState('');

  useEffect(() => {
    let active = true;
    const { mode, oobCode, apiKey, continueUrl, lang } = params;

    if (!mode || !oobCode) {
      setError('Invalid or incomplete email action link. Request a new link from BingeIt.');
      setVerifying(false);
      return;
    }

    if (mode === 'signIn') {
      try {
        const nextUrl = continueUrl
          ? new URL(continueUrl, window.location.origin)
          : new URL('/pass-gen', window.location.origin);
        if (nextUrl.origin !== window.location.origin) {
          throw new Error('Untrusted continue destination.');
        }
        nextUrl.searchParams.set('mode', mode);
        nextUrl.searchParams.set('oobCode', oobCode);
        if (apiKey) nextUrl.searchParams.set('apiKey', apiKey);
        if (lang) nextUrl.searchParams.set('lang', lang);
        window.location.replace(nextUrl.toString());
        return;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid verification redirect link.');
        setVerifying(false);
        return;
      }
    }

    // Remove single-use oobCode from browser address bar once captured in memory
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState({}, '', '/auth-action');
    }

    if (mode === 'resetPassword') {
      verifyResetCode(oobCode)
        .then((email) => {
          if (!active) return;
          setTargetEmail(email);
          setVerifying(false);
        })
        .catch((err) => {
          if (!active) return;
          setError(err instanceof Error ? err.message : 'This password reset link is invalid or expired.');
          setVerifying(false);
        });
    } else if (mode === 'verifyEmail' || mode === 'recoverEmail' || mode === 'verifyAndChangeEmail') {
      applyAuthActionCode(oobCode)
        .then((info) => {
          if (!active) return;
          if (info.email) setTargetEmail(info.email);
          setCompletedMessage(
            mode === 'verifyEmail'
              ? 'Your email address has been verified.'
              : 'Your account email security action has been applied.'
          );
          setVerifying(false);
        })
        .catch((err) => {
          if (!active) return;
          setError(err instanceof Error ? err.message : 'This action link is invalid or expired.');
          setVerifying(false);
        });
    } else {
      setError(`Unsupported email action (${mode}).`);
      setVerifying(false);
    }

    return () => {
      active = false;
    };
  }, [params]);

  async function handleResetSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (newPassword.length < 6 || newPassword.length > 128) {
      setError('Password must be between 6 and 128 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await confirmResetPassword(params.oobCode, newPassword);
      setCompletedMessage(
        targetEmail
          ? `Password updated for ${targetEmail}. You can now sign in on web or any BingeIt app.`
          : 'Password updated. You can now sign in on web or any BingeIt app.'
      );
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="legal-shell">
      <div className="container legal-container">
        <div className="legal-topbar">
          <button type="button" className="btn btn-glass btn-sm" onClick={onBackHome}>
            ← BACK TO <BingeWord>BINGEIT</BingeWord>
          </button>
          <span className="legal-pill">
            <ShieldIcon size={13} />
            <span>
              <BingeWord>BINGEIT</BingeWord> ACCOUNT SECURITY
            </span>
          </span>
        </div>

        <div className="legal-document">
          <header className="legal-doc-header">
            <span className="legal-kicker">AUTHENTICATION ACTION · ENCRYPTED</span>
            <h1 className="legal-title">
              {params.mode === 'resetPassword'
                ? 'RESET PASSWORD'
                : params.mode === 'signIn'
                  ? 'VERIFYING SIGN IN'
                  : 'ACCOUNT VERIFICATION'}
            </h1>
            <p className="legal-lead" style={{ marginBottom: 0 }}>
              {targetEmail ? (
                `Account: ${targetEmail}`
              ) : (
                <>
                  Manage your <BingeWord>BingeIt</BingeWord> security credentials cleanly.
                </>
              )}
            </p>
          </header>

          <div className="passgen-card" style={{ maxWidth: 520 }}>
            {verifying ? (
              <p style={{ margin: 0, color: 'var(--muted)' }}>Validating security link…</p>
            ) : completedMessage ? (
              <>
                <div className="alert alert-ok" role="status" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <CheckIcon size={18} />
                  <span>{renderBingeWords(completedMessage)}</span>
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
                  <button type="button" className="btn btn-gradient" onClick={onOpenSignIn}>
                    SIGN IN TO <BingeWord>BINGEIT</BingeWord>
                  </button>
                  <button type="button" className="btn btn-glass" onClick={onBackHome}>
                    RETURN HOME
                  </button>
                </div>
              </>
            ) : params.mode === 'resetPassword' && targetEmail ? (
              <>
                <h2 className="passgen-card-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <LockIcon size={18} />
                  CHOOSE A NEW PASSWORD
                </h2>
                {error && (
                  <div className="alert alert-error" role="alert">
                    {renderBingeWords(error)}
                  </div>
                )}
                <form onSubmit={handleResetSubmit} noValidate>
                  <div className="field">
                    <label htmlFor="bi-new-pass">New Password</label>
                    <input
                      id="bi-new-pass"
                      className="input"
                      type="password"
                      autoComplete="new-password"
                      maxLength={128}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="bi-confirm-pass">Confirm Password</label>
                    <input
                      id="bi-confirm-pass"
                      className="input"
                      type="password"
                      autoComplete="new-password"
                      maxLength={128}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn btn-gradient btn-lg"
                    style={{ width: '100%', marginTop: 8 }}
                    disabled={submitting}
                  >
                    {submitting ? 'UPDATING PASSWORD…' : 'UPDATE PASSWORD'}
                  </button>
                </form>
              </>
            ) : (
              <>
                {error && (
                  <div className="alert alert-error" role="alert">
                    {renderBingeWords(error)}
                  </div>
                )}
                <button type="button" className="btn btn-glass" onClick={onBackHome} style={{ marginTop: 12 }}>
                  RETURN TO <BingeWord>BINGEIT</BingeWord>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
