import React, { useEffect, useRef, useState } from 'react';
import {
  reloadAuthSession,
  sendVerificationEmailToUser,
  type AuthSession,
} from '../lib/firebase';
import {
  ApiClientError,
  claimLaunchOffer,
  formatOfferWindow,
  requestServerVerificationEmail,
  type HealthStatus,
  type LicenseRecord,
  type LicenseSummary,
} from '../lib/storeApi';
import { CheckIcon, CloseIcon, GiftIcon } from './Icons';

interface OfferClaimModalProps {
  open: boolean;
  session: AuthSession | null;
  health: HealthStatus | null;
  initialReferralCode?: string;
  onClose: () => void;
  onActivated: (license: LicenseRecord, summary?: LicenseSummary) => void;
  onGoToDownloads: () => void;
}

export const OfferClaimModal: React.FC<OfferClaimModalProps> = ({
  open,
  session,
  health,
  initialReferralCode = '',
  onClose,
  onActivated,
  onGoToDownloads,
}) => {
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [busy, setBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [needsVerify, setNeedsVerify] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setReferralCode(initialReferralCode);
    setError('');
    setNotice('');
    setNeedsVerify(Boolean(session && !session.emailVerified));
  }, [open, initialReferralCode, session]);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open || !session) return null;

  const offer = health?.offer;
  const promoDays = offer?.durationDays ?? 15;
  const offerWindow = formatOfferWindow(offer);

  async function handleClaim() {
    if (!session) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await claimLaunchOffer(session, referralCode);
      onActivated(res.license, res.summary);
      onClose();
      onGoToDownloads();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'EMAIL_NOT_VERIFIED') {
        setNeedsVerify(true);
      }
      setError(err instanceof Error ? err.message : 'Could not activate free launch pass.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendVerification() {
    if (!session) return;
    setError('');
    setVerifyBusy(true);
    try {
      const srv = await requestServerVerificationEmail(session).catch(() => ({
        sent: false,
        handledByServer: false,
        alreadyVerified: false,
      }));
      if (srv.alreadyVerified) {
        await reloadAuthSession();
        setNeedsVerify(false);
        setNotice('Email already verified! Click Activate Free Pass below.');
        return;
      }
      if (!srv.handledByServer) {
        await sendVerificationEmailToUser();
      }
      setNotice(`Verification link sent to ${session.email}. Confirm it in your inbox, then click Recheck Verification.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setVerifyBusy(false);
    }
  }

  async function handleRecheckVerification() {
    setError('');
    setVerifyBusy(true);
    try {
      const res = await reloadAuthSession();
      if (res.emailVerified) {
        setNeedsVerify(false);
        setNotice('Email verified! Ready to activate your free 15-day pass.');
      } else {
        setError('Email is still not verified yet. Open your inbox link and retry.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification check failed.');
    } finally {
      setVerifyBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offer-claim-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-head">
          <div>
            <h2 id="offer-claim-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <GiftIcon size={17} />
              CLAIM {promoDays}-DAY FREE PASS
            </h2>
            <p className="modal-subtitle">
              Free access for your account across macOS, Windows &amp; Android.
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-btn"
            aria-label="Close offer claim dialog"
            onClick={() => !busy && onClose()}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="release-row offer-summary-row">
          <div>
            <div className="release-platform">{promoDays}-Day Launch Pass</div>
            <div className="release-arch">{session.email}</div>
          </div>
          <span className="offer-price-tag tabular-nums">FREE · ₹0</span>
        </div>

        {needsVerify && (
          <div className="alert alert-info" style={{ marginBottom: 14 }}>
            <div style={{ fontWeight: 700, color: '#fff', marginBottom: 4 }}>
              Verify Your Email
            </div>
            <div style={{ fontSize: 13 }}>
              Confirm <strong>{session.email}</strong> once before activating your pass.
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <button
                type="button"
                className="btn btn-bronze btn-sm"
                disabled={verifyBusy}
                onClick={handleSendVerification}
              >
                {verifyBusy ? 'SENDING…' : 'SEND LINK'}
              </button>
              <button
                type="button"
                className="btn btn-glass btn-sm"
                disabled={verifyBusy}
                onClick={handleRecheckVerification}
              >
                <CheckIcon size={13} />
                I VERIFIED
              </button>
            </div>
          </div>
        )}

        <div className="field">
          <label htmlFor="offer-ref-code">Referral Code (optional)</label>
          <input
            id="offer-ref-code"
            type="text"
            className="input mono"
            value={referralCode}
            onChange={(e) => setReferralCode(e.target.value)}
            placeholder="BINGE-XXXXXX"
            maxLength={24}
            disabled={busy}
          />
        </div>

        {notice && (
          <div className="alert alert-ok" role="status">
            {notice}
          </div>
        )}

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <button
          type="button"
          className="btn btn-bronze btn-lg btn-wrap auth-submit-btn"
          style={{ width: '100%', marginTop: 4 }}
          onClick={handleClaim}
          disabled={busy || Boolean(offer && !offer.active)}
        >
          {busy
            ? 'ACTIVATING PASS…'
            : offer && !offer.active
              ? offer.upcoming
                ? `OFFER OPENS ${offerWindow.startLabel.toUpperCase()}`
                : `${offerWindow.shortRange.toUpperCase()} OFFER ENDED`
              : `ACTIVATE ${promoDays}-DAY FREE PASS`}
        </button>
      </div>
    </div>
  );
};
