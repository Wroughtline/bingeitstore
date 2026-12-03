import React, { useEffect, useRef, useState } from 'react';
import {
  createAccount,
  isFirebaseConfigured,
  resetPassword,
  signInAccount,
  signInWithGoogle,
} from '../lib/firebase';
import { requestServerPasswordReset } from '../lib/storeApi';
import { BingeWord } from './BingeWord';
import { ChevronLeftIcon, CloseIcon, GoogleIcon, MailIcon } from './Icons';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'signin' | 'signup';
  pendingReferralCode?: string;
  onClose: () => void;
  onSuccess: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialMode = 'signup',
  pendingReferralCode = '',
  onClose,
  onSuccess,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [method, setMethod] = useState<'choose' | 'email'>('choose');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const emailInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMode(initialMode);
    setMethod('choose');
    setError('');
    setNotice('');
  }, [initialMode, open]);

  useEffect(() => {
    if (!open) return;
    if (method === 'email') {
      emailInputRef.current?.focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, method, onClose]);

  if (!open) return null;

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const trimmedEmail = email.trim();
    if (!EMAIL_RE.test(trimmedEmail) || trimmedEmail.length > 254 || password.length < 6 || password.length > 128) {
      setError('Enter a valid email and a password between 6 and 128 characters.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        await createAccount(trimmedEmail, password);
      } else {
        await signInAccount(trimmedEmail, password);
      }
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    setError('');
    setBusy(true);
    try {
      try {
        sessionStorage.setItem('bingeit_post_auth_guide', '1');
      } catch {
        // ignore storage restrictions
      }
      await signInWithGoogle();
      onSuccess();
      onClose();
    } catch (err) {
      try {
        sessionStorage.removeItem('bingeit_post_auth_guide');
      } catch {
        // ignore
      }
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReset() {
    const trimmedEmail = email.trim();
    if (!EMAIL_RE.test(trimmedEmail)) {
      setError('Enter a valid account email above to receive a reset link.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const serverRes = await requestServerPasswordReset(trimmedEmail).catch(() => ({
        sent: false,
        handledByServer: false,
      }));
      if (!serverRes.handledByServer) {
        await resetPassword(trimmedEmail);
      }
      setNotice('Password reset link sent to your email.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset email.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-head">
          <div>
            <h2 id="auth-modal-title" className="modal-title">
              {mode === 'signin' ? (
                <>
                  SIGN IN TO <BingeWord>BINGEIT</BingeWord>
                </>
              ) : (
                <>
                  CREATE <BingeWord>BINGEIT</BingeWord> ID
                </>
              )}
            </h2>
            <p className="modal-subtitle">
              {mode === 'signin'
                ? 'Access your launch pass, referrals, and downloads.'
                : 'Create your free account in seconds — no card required.'}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close sign in dialog"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>

        {pendingReferralCode && (
          <div className="alert alert-ok" role="status" style={{ fontSize: 13 }}>
            Invite code <strong className="mono">{pendingReferralCode}</strong> ready — sign in with Google or verify your email to link it.
          </div>
        )}

        <div className="tabs-row" role="tablist" aria-label="Account mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            className={`tab-btn ${mode === 'signup' ? 'tab-btn-active' : ''}`}
            onClick={() => {
              setMode('signup');
              setMethod('choose');
              setError('');
              setNotice('');
            }}
          >
            CREATE ID
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signin'}
            className={`tab-btn ${mode === 'signin' ? 'tab-btn-active' : ''}`}
            onClick={() => {
              setMode('signin');
              setMethod('choose');
              setError('');
              setNotice('');
            }}
          >
            SIGN IN
          </button>
        </div>

        {error && (
          <div id="nm-auth-error" className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="alert alert-info" role="status">
            {notice}
          </div>
        )}

        {method === 'choose' ? (
          <div className="auth-option-list">
            <button
              type="button"
              className="btn btn-gradient btn-lg auth-option-btn"
              onClick={handleGoogle}
              disabled={busy}
            >
              <GoogleIcon size={18} />
              {mode === 'signup' ? 'SIGN UP WITH GOOGLE' : 'SIGN IN WITH GOOGLE'}
            </button>

            <button
              type="button"
              className="btn btn-glass btn-lg auth-option-btn"
              onClick={() => {
                setMethod('email');
                setError('');
                setNotice('');
              }}
              disabled={busy}
            >
              <MailIcon size={17} />
              {mode === 'signup' ? 'SIGN UP WITH EMAIL' : 'SIGN IN WITH EMAIL'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <div className="auth-back-row">
              <button
                type="button"
                className="auth-back-btn"
                onClick={() => {
                  setMethod('choose');
                  setError('');
                  setNotice('');
                }}
              >
                <ChevronLeftIcon size={14} />
                ALL OPTIONS
              </button>
              <span className="auth-method-tag">
                {mode === 'signup' ? 'EMAIL SIGN UP' : 'EMAIL SIGN IN'}
              </span>
            </div>

            <div className="field">
              <label htmlFor="nm-auth-email">Email</label>
              <input
                ref={emailInputRef}
                id="nm-auth-email"
                className="input"
                type="email"
                autoComplete="email"
                maxLength={254}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'nm-auth-error' : undefined}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="nm-auth-password">Password</label>
              <input
                id="nm-auth-password"
                className="input"
                type="password"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                maxLength={128}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'nm-auth-error' : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-gradient btn-lg auth-submit-btn"
              style={{ width: '100%', marginTop: 6 }}
              disabled={busy}
            >
              {busy
                ? 'AUTHENTICATING…'
                : mode === 'signin'
                  ? 'SIGN IN'
                  : 'CREATE ACCOUNT'}
            </button>

            {isFirebaseConfigured && mode === 'signin' && (
              <div style={{ marginTop: 10, textAlign: 'right' }}>
                <button
                  type="button"
                  className="auth-forgot-btn"
                  onClick={handleReset}
                >
                  Forgot password?
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
