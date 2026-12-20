import React, { useState } from 'react';
import { formatOfferWindow, type DashboardData } from '../../lib/storeApi';
import { CheckIcon, ClockIcon, GiftIcon, ShieldIcon } from '../Icons';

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
  const offerWindow = formatOfferWindow(offer);
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [redeemInput, setRedeemInput] = useState('');
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemError, setRedeemError] = useState('');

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
      <div style={{ minWidth: 0 }}>
        <div className="dash-card-head">
          <div>
            <span className="dash-kicker">SUBSCRIPTION STATUS</span>
            <h2 className="dash-card-title">
              {license?.planName ||
                (offer.active ? `${offerWindow.shortRange} Free ${offer.durationDays}-Day Pass Eligible` : 'No Pass Active')}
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
          </>
        ) : (
          <div className="dash-empty-offer">
            <p className="dash-muted-copy">
              {summary.revoked
                ? `Access paused${license?.revokedReason ? `: ${license.revokedReason}` : ''}. Contact support or redeem a new pass key.`
                : summary.expired
                  ? 'Your previous pass expired. Invite friends below to earn bonus days, or redeem a pass key.'
                  : offer.active
                    ? `Claim our free ${offer.durationDays}-day launch offer (${offerWindow.longRange}) across macOS, Windows, and Android.`
                    : offer.upcoming
                      ? `The ${offerWindow.longRange} Free ${offer.durationDays}-Day Launch Pass opens shortly.`
                      : `Claim window closed (${offerWindow.endLabel}). Redeem a pass key or earn bonus days via referrals.`}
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
      </div>

      <div style={{ minWidth: 0 }}>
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
    </div>
  );
};
