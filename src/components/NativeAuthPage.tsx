import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createAccount,
  getCurrentFirebaseCredentials,
  isFirebaseConfigured,
  signInAccount,
  signInWithGoogle,
  type AuthSession,
} from '../lib/firebase';
import { createAppAuthHandoff } from '../lib/storeApi';
import { BingeWord } from './BingeWord';
import { CheckIcon, PlatformIcon, ShieldIcon } from './Icons';

interface NativeAuthPageProps {
  session: AuthSession | null;
  onBackHome: () => void;
}

const VALID_STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;
const AUTO_HANDOFF_KEY = 'bi_native_auth_auto_state';

function isAllowedClientCallback(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.username || u.password) return false;
    if (u.protocol === 'bingeit:') {
      return u.hostname === 'auth' && (u.pathname === '' || u.pathname === '/');
    }
    if (u.protocol === 'http:') {
      if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return false;
      const port = Number(u.port);
      if (!Number.isInteger(port) || port < 1024 || port > 65535) return false;
      return /^\/[A-Za-z0-9/_-]*$/.test(u.pathname) && !u.pathname.includes('..');
    }
    return false;
  } catch {
    return false;
  }
}

function platformDisplayName(raw: string): string {
  switch (raw.toLowerCase()) {
    case 'macos':
      return 'macOS';
    case 'windows':
      return 'Windows';
    case 'android':
      return 'Android';
    default:
      return 'Desktop & Mobile';
  }
}

export const NativeAuthPage: React.FC<NativeAuthPageProps> = ({
  session,
  onBackHome,
}) => {
  const [params] = useState(() => {
    if (typeof window === 'undefined') {
      return { platform: 'desktop', callback: '', state: '' };
    }
    const sp = new URLSearchParams(window.location.search);
    return {
      platform: sp.get('platform')?.trim() || 'desktop',
      callback: sp.get('callback')?.trim() || '',
      state: sp.get('state')?.trim() || '',
    };
  });

  const validRequest = useMemo(
    () => isAllowedClientCallback(params.callback) && VALID_STATE_RE.test(params.state),
    [params.callback, params.state]
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [handoffUrl, setHandoffUrl] = useState('');
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [emailMode, setEmailMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const autoTriggeredRef = useRef(false);

  const completeHandoff = useCallback(async () => {
    if (!validRequest) return;
    setError('');
    setBusy(true);
    try {
      const creds = await getCurrentFirebaseCredentials(true);
      const res = await createAppAuthHandoff({
        idToken: creds.idToken,
        refreshToken: creds.refreshToken,
        callback: params.callback,
        state: params.state,
      });
      try {
        sessionStorage.removeItem(AUTO_HANDOFF_KEY);
      } catch {
        // ignore storage restrictions
      }
      setHandoffUrl(res.redirectUrl);
      window.location.assign(res.redirectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete sign-in handoff to app.');
    } finally {
      setBusy(false);
    }
  }, [params.callback, params.state, validRequest]);

  // Complete handoff automatically right after a redirect-based Google sign-in returns
  useEffect(() => {
    if (!validRequest || !session || handoffUrl || autoTriggeredRef.current) return;
    let pendingState = '';
    try {
      pendingState = sessionStorage.getItem(AUTO_HANDOFF_KEY) || '';
    } catch {
      pendingState = '';
    }
    if (pendingState && pendingState === params.state) {
      autoTriggeredRef.current = true;
      completeHandoff();
    }
  }, [session, validRequest, handoffUrl, params.state, completeHandoff]);

  async function handleGoogleAuth() {
    setError('');
    setBusy(true);
    try {
      try {
        sessionStorage.setItem(AUTO_HANDOFF_KEY, params.state);
      } catch {
        // ignore storage errors
      }
      await signInWithGoogle();
      autoTriggeredRef.current = true;
      await completeHandoff();
    } catch (err) {
      try {
        sessionStorage.removeItem(AUTO_HANDOFF_KEY);
      } catch {
        // ignore
      }
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
      setBusy(false);
    }
  }

  async function handleEmailAuth(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const trimmed = email.trim();
    if (!trimmed.includes('@') || password.length < 6) {
      setError('Enter a valid email and a password of at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      if (emailMode === 'signup') {
        await createAccount(trimmed, password);
      } else {
        await signInAccount(trimmed, password);
      }
      autoTriggeredRef.current = true;
      await completeHandoff();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
      setBusy(false);
    }
  }

  const label = platformDisplayName(params.platform);

  return (
    <section className="legal-shell">
      <div className="container legal-container">
        <div className="legal-topbar">
          <button type="button" className="btn btn-glass btn-sm" onClick={onBackHome}>
            ← BACK TO <BingeWord>BINGEIT</BingeWord>
          </button>
          <span className="legal-pill">
            <PlatformIcon platform={label} />
            <span>
              <BingeWord>BINGEIT</BingeWord> FOR {label.toUpperCase()}
            </span>
          </span>
        </div>

        <div className="legal-document">
          <header className="legal-doc-header">
            <span className="legal-kicker">APP AUTHENTICATION · GOOGLE &amp; EMAIL SIGN-UP</span>
            <h1 className="legal-title">
              CONNECT YOUR <BingeWord>BINGEIT</BingeWord> APP
            </h1>
            <p className="legal-lead" style={{ marginBottom: 0 }}>
              Sign up or sign in cleanly in your browser and send a short-lived verified session back to <BingeWord>BingeIt</BingeWord> for {label}.
            </p>
          </header>

          <div className="passgen-card" style={{ maxWidth: 540 }}>
            {!validRequest ? (
              <>
                <div className="alert alert-error" role="alert">
                  Invalid or untrusted app callback parameters. Return to your <BingeWord>BingeIt</BingeWord> app and click Continue with Google again.
                </div>
                <button type="button" className="btn btn-glass" onClick={onBackHome} style={{ marginTop: 12 }}>
                  RETURN TO STORE
                </button>
              </>
            ) : handoffUrl ? (
              <>
                <div className="alert alert-ok" role="status" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <CheckIcon size={18} />
                  <span>
                    Authentication verified! Returning you to <BingeWord>BingeIt</BingeWord> for {label}…
                  </span>
                </div>
                <p className="passgen-card-desc" style={{ marginTop: 14 }}>
                  If <BingeWord>BingeIt</BingeWord> does not come to the front automatically, click the button below:
                </p>
                <a className="btn btn-gradient btn-lg" href={handoffUrl} style={{ width: '100%', textAlign: 'center' }}>
                  OPEN <BingeWord>BINGEIT</BingeWord> APP
                </a>
              </>
            ) : (
              <>
                <h2 className="passgen-card-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <ShieldIcon size={18} />
                  {session ? 'CONFIRM ACCOUNT FOR APP' : 'SIGN UP OR SIGN IN WITH GOOGLE'}
                </h2>

                {error && (
                  <div className="alert alert-error" role="alert">
                    {error}
                  </div>
                )}

                {session ? (
                  <>
                    <div className="pass-row" style={{ marginBottom: 16 }}>
                      <div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>Signed in on browser as</div>
                        <div className="mono" style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                          {session.email}
                        </div>
                      </div>
                      <span className="pill pill-ok">READY</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-gradient btn-lg btn-wrap"
                      style={{ width: '100%' }}
                      disabled={busy}
                      onClick={completeHandoff}
                    >
                      {busy ? (
                        'CONNECTING TO APP…'
                      ) : (
                        <>
                          CONTINUE TO <BingeWord>BINGEIT</BingeWord> AS {session.email.toUpperCase()}
                        </>
                      )}
                    </button>
                    {isFirebaseConfigured && (
                      <button
                        type="button"
                        className="btn btn-glass btn-lg"
                        style={{ width: '100%', marginTop: 10 }}
                        disabled={busy}
                        onClick={handleGoogleAuth}
                      >
                        USE A DIFFERENT GOOGLE ACCOUNT
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <p className="passgen-card-desc">
                      New Google accounts are created automatically in one tap — no separate sign-up form needed.
                    </p>
                    {isFirebaseConfigured && (
                      <button
                        type="button"
                        className="btn btn-gradient btn-lg"
                        style={{ width: '100%' }}
                        disabled={busy}
                        onClick={handleGoogleAuth}
                      >
                        {busy ? 'OPENING GOOGLE…' : 'CONTINUE WITH GOOGLE'}
                      </button>
                    )}

                    <div style={{ marginTop: 14, textAlign: 'center' }}>
                      <button
                        type="button"
                        className="btn btn-glass btn-sm"
                        onClick={() => setShowEmailForm((v) => !v)}
                      >
                        {showEmailForm ? 'HIDE EMAIL SIGN IN' : 'OR USE EMAIL & PASSWORD'}
                      </button>
                    </div>

                    {showEmailForm && (
                      <form onSubmit={handleEmailAuth} style={{ marginTop: 16 }} noValidate>
                        <div className="tabs-row" role="tablist" aria-label="Sign-in mode" style={{ marginBottom: 14 }}>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={emailMode === 'signin'}
                            className={`tab-btn ${emailMode === 'signin' ? 'tab-btn-active' : ''}`}
                            onClick={() => setEmailMode('signin')}
                          >
                            SIGN IN
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={emailMode === 'signup'}
                            className={`tab-btn ${emailMode === 'signup' ? 'tab-btn-active' : ''}`}
                            onClick={() => setEmailMode('signup')}
                          >
                            CREATE ACCOUNT
                          </button>
                        </div>
                        <div className="field">
                          <label htmlFor="native-email">Email</label>
                          <input
                            id="native-email"
                            className="input"
                            type="email"
                            autoComplete="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@example.com"
                            required
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="native-pass">Password</label>
                          <input
                            id="native-pass"
                            className="input"
                            type="password"
                            autoComplete={emailMode === 'signin' ? 'current-password' : 'new-password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Minimum 6 characters"
                            required
                          />
                        </div>
                        <button
                          type="submit"
                          className="btn btn-gradient btn-lg"
                          style={{ width: '100%' }}
                          disabled={busy}
                        >
                          {busy
                            ? 'CONNECTING…'
                            : emailMode === 'signup'
                              ? 'CREATE ACCOUNT & CONNECT APP'
                              : 'SIGN IN & CONNECT APP'}
                        </button>
                      </form>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
