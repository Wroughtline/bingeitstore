import React, { useState } from 'react';
import type { DashboardData } from '../../lib/storeTypes';
import { CheckIcon, CopyIcon, GiftIcon, UsersIcon } from '../Icons';

interface ReferralHubProps {
  data: DashboardData;
  initialFriendCode?: string;
  onApplyCode: (code: string) => Promise<{ settled: boolean; bonusDays: number }>;
}

export const ReferralHub: React.FC<ReferralHubProps> = ({
  data,
  initialFriendCode = '',
  onApplyCode,
}) => {
  const { referrals, user } = data;
  const [copiedWhat, setCopiedWhat] = useState('');
  const [friendCode, setFriendCode] = useState(initialFriendCode);
  const [applyBusy, setApplyBusy] = useState(false);
  const [applyMsg, setApplyMsg] = useState('');
  const [applyError, setApplyError] = useState('');

  async function copyText(val: string, key: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedWhat(key);
      setTimeout(() => setCopiedWhat(''), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleApply(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = friendCode.trim().toUpperCase();
    if (!cleaned) {
      setApplyError('Enter a valid referral code.');
      return;
    }
    setApplyError('');
    setApplyMsg('');
    setApplyBusy(true);
    try {
      const res = await onApplyCode(cleaned);
      setApplyMsg(
        res.settled
          ? `Referral linked! ${res.bonusDays > 0 ? `+${res.bonusDays} bonus days added to your subscription.` : 'Referrer reward credited.'}`
          : 'Referral linked! Free 15-day launch passes stay capped at 15 days — your inviter earns bonus days once you activate a Paid Pass or Pass Key.'
      );
      setFriendCode('');
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'Could not apply referral code.');
    } finally {
      setApplyBusy(false);
    }
  }

  return (
    <div className="dash-card">
      <div className="dash-card-head">
        <div>
          <span className="dash-kicker">REFERRAL PROGRAM</span>
          <h2 className="dash-card-title">INVITE FRIENDS · EARN ON UPGRADES</h2>
        </div>
        <span className="pill pill-bronze tabular-nums">
          <UsersIcon size={13} />
          +{referrals.referrerBonusDays}D / {referrals.requiresPaidUpgrade !== false ? 'PAID FRIEND' : 'FRIEND'}
        </span>
      </div>

      <p className="dash-muted-copy" style={{ marginBottom: 14 }}>
        {referrals.requiresPaidUpgrade !== false ? (
          <>
            Share your link below. When a friend activates a <strong style={{ color: '#fff' }}>Paid Pass or Pass Key</strong>, you earn{' '}
            <strong style={{ color: '#fff' }}>+{referrals.referrerBonusDays} bonus days</strong> (up to {referrals.maxReferrals} rewarded invites). Free 15-day launch claims stay strictly capped at 15 days.
          </>
        ) : (
          <>
            Share your link below. Each verified friend earns you{' '}
            <strong style={{ color: '#fff' }}>+{referrals.referrerBonusDays} bonus days</strong>
            {referrals.refereeBonusDays > 0 ? (
              <> and gives them <strong style={{ color: '#fff' }}>+{referrals.refereeBonusDays} extra days</strong></>
            ) : null}{' '}
            (up to {referrals.maxReferrals} rewarded invites).
          </>
        )}
      </p>

      {referrals.blocked && (
        <div className="alert alert-error" role="alert">
          Referral payouts are paused on this account. Contact support if you believe this is an error.
        </div>
      )}

      <div className="ref-share-box">
        <div className="ref-code-row">
          <span className="ref-label">YOUR CODE</span>
          <span className="mono ref-code-val tabular-nums">{referrals.code}</span>
          <button
            type="button"
            className="btn btn-glass btn-sm"
            onClick={() => copyText(referrals.code, 'code')}
          >
            {copiedWhat === 'code' ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
            {copiedWhat === 'code' ? 'COPIED' : 'COPY CODE'}
          </button>
        </div>

        <div className="ref-link-row">
          <input
            type="text"
            readOnly
            aria-label="Your referral invite link"
            className="input mono"
            style={{ fontSize: 12, minHeight: 38 }}
            value={referrals.shareUrl}
          />
          <button
            type="button"
            className="btn btn-gradient btn-sm"
            onClick={() => copyText(referrals.shareUrl, 'link')}
          >
            {copiedWhat === 'link' ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
            {copiedWhat === 'link' ? 'LINK COPIED' : 'COPY INVITE LINK'}
          </button>
        </div>
      </div>

      <div className="ref-mini-stats tabular-nums">
        <div className="ref-mini-stat">
          <span>INVITES USED</span>
          <strong>{referrals.count} / {referrals.maxReferrals}</strong>
        </div>
        <div className="ref-mini-stat">
          <span>DAYS EARNED</span>
          <strong>+{referrals.bonusDaysEarned}D</strong>
        </div>
        <div className="ref-mini-stat">
          <span>REFERRED BY</span>
          <strong>{user.referredByCode || 'NONE'}</strong>
        </div>
      </div>

      {!user.referredByCode && referrals.enabled && (
        <form className="redeem-form" onSubmit={handleApply}>
          <label htmlFor="dash-friend-ref" className="ref-form-label">
            <GiftIcon size={13} />
            HAVE A FRIEND&apos;S REFERRAL CODE?
          </label>
          <div className="redeem-row">
            <input
              id="dash-friend-ref"
              type="text"
              className="input mono"
              value={friendCode}
              onChange={(e) => setFriendCode(e.target.value)}
              placeholder="BINGE-XXXXXX"
              maxLength={24}
              disabled={applyBusy}
            />
            <button type="submit" className="btn btn-glass" disabled={applyBusy}>
              {applyBusy ? 'LINKING…' : 'APPLY CODE'}
            </button>
          </div>
          {applyError && (
            <div className="alert alert-error" role="alert" style={{ marginTop: 10, marginBottom: 0 }}>
              {applyError}
            </div>
          )}
          {applyMsg && (
            <div className="alert alert-ok" role="status" style={{ marginTop: 10, marginBottom: 0 }}>
              {applyMsg}
            </div>
          )}
        </form>
      )}

      <div className="ref-history-wrap">
        <h3 className="ref-subhead">INVITED FRIENDS ({referrals.entries.length})</h3>
        {referrals.entries.length === 0 ? (
          <p className="dash-muted-copy" style={{ fontSize: 13 }}>
            No invites redeemed yet. Copy your invite link above to share with friends.
          </p>
        ) : (
          <div className="pass-list">
            {referrals.entries.map((entry) => (
              <div className="pass-row" key={entry.id}>
                <div>
                  <div className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
                    {entry.maskedEmail}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                    {new Date(entry.createdAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </div>
                </div>
                <span
                  className={`pill tabular-nums ${
                    entry.status === 'rewarded'
                      ? 'pill-ok'
                      : entry.status === 'awaiting_upgrade'
                        ? 'pill-bronze'
                        : 'pill-warn'
                  }`}
                >
                  {entry.status === 'rewarded'
                    ? `+${entry.rewardDays}D EARNED`
                    : entry.status === 'awaiting_upgrade'
                      ? '15D CLAIMED · AWAITING PAID UPGRADE'
                      : 'PENDING VERIFICATION'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
