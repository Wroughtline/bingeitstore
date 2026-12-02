import React, { useState } from 'react';
import type { DashboardData } from '../../lib/storeTypes';
import { BingeWord } from '../BingeWord';
import { CheckIcon, ClockIcon, CopyIcon, GiftIcon, ShieldIcon } from '../Icons';

interface SubscriptionCardProps {
  data: DashboardData;
  claimBusy: boolean;
  onClaimOffer: () => void;
  onRedeemCode: (code: string) => Promise<void>;
  onOpenVerifyPrompt: () => void;
}

export const SubscriptionCard: React.FC<SubscriptionCardProps> = ({
  data,
  claimBusy,
  onClaimOffer,
  onRedeemCode,
  onOpenVerifyPrompt,
}) => {
  const { license, summary, offer, user } = data;
  const [copied, setCopied] = useState(false);
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [redeemInput, setRedeemInput] = useState('');
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemError, setRedeemError] = useState('');

  async function copyLicenseKey() {
    if (!license?.licenseKey) return;
    try {
      await navigator.clipboard.writeText(license.licenseKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleRedeem(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = redeemInput.trim().toUpperCase();
    if (!cleaned) {
      setRedeemError('Enter a pass key (e.g. BI-XXXX-XXXX-XXXX-XXXX).');
      return;
    }
    setRedeemError('');
    setRedeemBusy(true);
    try {
      await onRedeemCode(cleaned);
      setRedeemInput('');
      setRedeemOpen(false);
    } catch (err) {
      setRedeemError(err instanceof Error ? err.message : 'Could not redeem pass key.');
    } finally {
      setRedeemBusy(false);
    }
  }

  const expiringSoon = summary.active && summary.daysRemaining <= 3;
  const statusPillClass = summary.revoked
    ? 'pill pill-danger'
    : summary.expired
      ? 'pill pill-warn'
      : expiringSoon
        ? 'pill pill-warn'
        : summary.active
          ? 'pill pill-ok'
          : 'pill';

  const statusLabel = summary.revoked
    ? 'SUSPENDED'
    : summary.expired
      ? 'EXPIRED'
      : summary.active
        ? expiringSoon
          ? 'EXPIRING SOON'
          : 'ACTIVE'
        : 'NO ACTIVE PASS';

  return (
    <div className="dash-card dash-hero-card">
      <div className="dash-card-head">
        <div>
          <span className="dash-kicker">SUBSCRIPTION STATUS</span>
          <h2 className="dash-card-title">
            {license?.planName || (offer.active ? 'Dec 1–15 Free 15-Day Pass Eligible' : 'No Pass Active')}
          </h2>
        </div>
        <span className={statusPillClass}>
          {summary.active ? <CheckIcon size={13} /> : <ClockIcon size={13} />}
          {statusLabel}
        </span>
      </div>

      {summary.active && license ? (
        <>
          <div className="dash-countdown-row">
            <div className="dash-countdown-main tabular-nums">
              <span className="dash-countdown-num">{summary.daysRemaining}d</span>
              <span className="dash-countdown-sub">{summary.hoursRemaining}h remaining</span>
            </div>
            <div className="dash-expiry-date tabular-nums">
              Valid through{' '}
              <strong>
                {license.expiresAt
                  ? new Date(license.expiresAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })
                  : '—'}
              </strong>
            </div>
          </div>

          <div className="dash-progress-track" aria-label="Remaining subscription time">
            <div
              className="dash-progress-fill"
              style={{ width: `${summary.percentRemaining}%` }}
            />
          </div>

          <div className="dash-sub-meta">
            <div className="key-box">
              <span>{license.licenseKey}</span>
              <button
                type="button"
                className="icon-btn key-copy-btn"
                aria-label={copied ? 'License key copied' : 'Copy license key'}
                onClick={copyLicenseKey}
              >
                {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
              </button>
            </div>
            <span className="pill">
              <ShieldIcon size={12} />
              UP TO {license.maxDevices || 3} DEVICES · MACOS / WIN / ANDROID
            </span>
          </div>
          <p className="dash-muted-copy" style={{ fontSize: 12.5, marginTop: 12 }}>
            Sign in inside <BingeWord>BingeIt</BingeWord> for macOS, Windows, or Android with <strong style={{ color: '#fff' }}>{user.email}</strong> — your pass syncs automatically.
          </p>
        </>
      ) : (
        <div className="dash-empty-offer">
          <p className="dash-muted-copy">
            {summary.revoked
              ? `Access paused${license?.revokedReason ? `: ${license.revokedReason}` : ''}. Contact support or redeem a new pass key.`
              : summary.expired
                ? 'Your previous pass expired. Invite friends with your referral link below to earn bonus days, or redeem a pass key.'
                : offer.active
                  ? 'Razorpay billing is currently paused — claim our free 15-day launch offer (Dec 1 – Dec 15, 2026) across macOS, Windows, and Android.'
                  : offer.upcoming
                    ? 'The Dec 1 – Dec 15 Free 15-Day Launch Pass opens shortly.'
                    : 'Claim window closed (Dec 15, 2026). Redeem an issued pass key or earn bonus days via referrals.'}
          </p>

          {!user.promoClaimed && offer.active && (
            user.emailVerified ? (
              <button
                type="button"
                className="btn btn-bronze btn-lg"
                disabled={claimBusy}
                onClick={onClaimOffer}
              >
                <GiftIcon size={16} />
                {claimBusy ? 'ACTIVATING 15-DAY PASS…' : `CLAIM FREE ${offer.durationDays}-DAY PASS`}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-bronze btn-lg btn-wrap"
                onClick={onOpenVerifyPrompt}
              >
                <ShieldIcon size={16} />
                VERIFY EMAIL TO CLAIM {offer.durationDays}-DAY PASS
              </button>
            )
          )}
        </div>
      )}

      <div className="dash-card-actions">
        <button
          type="button"
          className="btn btn-glass btn-sm"
          onClick={() => {
            setRedeemOpen((v) => !v);
            setRedeemError('');
          }}
        >
          {redeemOpen ? 'CLOSE KEY ENTRY' : 'REDEEM PASS KEY'}
        </button>
      </div>

      {redeemOpen && (
        <form className="redeem-form" onSubmit={handleRedeem}>
          <div className="redeem-row">
            <input
              type="text"
              className="input mono"
              aria-label="Pass activation key"
              value={redeemInput}
              onChange={(e) => setRedeemInput(e.target.value)}
              placeholder="BI-XXXX-XXXX-XXXX-XXXX"
              maxLength={40}
              disabled={redeemBusy}
            />
            <button type="submit" className="btn btn-light-invert" disabled={redeemBusy}>
              {redeemBusy ? 'ACTIVATING…' : 'ACTIVATE KEY'}
            </button>
          </div>
          {redeemError && (
            <div className="alert alert-error" role="alert" style={{ marginTop: 10, marginBottom: 0 }}>
              {redeemError}
            </div>
          )}
        </form>
      )}
    </div>
  );
};
