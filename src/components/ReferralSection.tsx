import React from 'react';
import type { HealthStatus } from '../lib/storeApi';
import { ShieldIcon, UsersIcon } from './Icons';

interface ReferralSectionProps {
  health: HealthStatus | null;
  hasSession: boolean;
  onSignIn: () => void;
  onOpenDashboard: () => void;
}

export const ReferralSection: React.FC<ReferralSectionProps> = ({
  health,
  hasSession,
  onSignIn,
  onOpenDashboard,
}) => {
  const offer = health?.offer;
  const referrals = health?.referrals;
  const promoDays = offer?.durationDays ?? 15;
  const requiresPaid = referrals?.requiresPaidUpgrade ?? true;
  const referrerDays = referrals?.referrerBonusDays ?? 7;
  const refereeDays = referrals?.refereeBonusDays ?? 0;

  const referralFeatures = [
    requiresPaid
      ? `Earn +${referrerDays} extra ${referrerDays === 1 ? 'day' : 'days'} when a friend unlocks a Paid Pass or Pass Key`
      : `Earn +${referrerDays} extra ${referrerDays === 1 ? 'day' : 'days'} per verified friend invite`,
    requiresPaid
      ? `Free 15-day launch claims stay strictly capped at ${promoDays} days`
      : `Up to ${referrals?.maxReferralsPerUser ?? 12} rewarded invites per account`,
    ...(refereeDays > 0
      ? [
          requiresPaid
            ? `Invited friends receive +${refereeDays} bonus ${refereeDays === 1 ? 'day' : 'days'} on paid upgrade`
            : `Invited friends receive +${refereeDays} welcome ${refereeDays === 1 ? 'day' : 'days'}`,
        ]
      : []),
    'Track invite status, keys & expiry in Dashboard',
  ];

  return (
    <section id="referrals" className="pricing-section referral-section">
      <div className="container">
        <div className="section-header-block">
          <h2 className="section-display">REFERRALS</h2>
          <p className="section-lead">
            {requiresPaid
              ? 'Invite friends and earn extra days whenever they activate a Paid Pass or Pass Key.'
              : 'Invite friends and earn extra days for every verified account that joins.'}
          </p>
        </div>

        <div className="tiers-grid tiers-grid--single">
          <article id="security" className="tier-card tier-card--glass">
            <div>
              <h3 className="tier-name">INVITE &amp; EXTEND</h3>
              <div className="tier-price-row tabular-nums">
                <span className="tier-price">+{referrerDays}D</span>
                <span className="tier-cycle">{requiresPaid ? '/ PAID FRIEND UPGRADE' : '/ VERIFIED FRIEND'}</span>
              </div>
              <p className="tier-summary">
                {requiresPaid
                  ? 'Share your invite link — earn bonus days only when invited friends upgrade to a Paid Pass or Pass Key.'
                  : 'Share your invite link and extend your subscription without any card or checkout.'}
              </p>
              <ul className="tier-list">
                {referralFeatures.map((item) => (
                  <li key={item}>
                    <UsersIcon size={15} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              className="btn btn-glass btn-lg"
              style={{ width: '100%' }}
              onClick={hasSession ? onOpenDashboard : onSignIn}
            >
              <ShieldIcon size={15} />
              {hasSession ? 'OPEN REFERRAL HUB' : 'GET REFERRAL LINK'}
            </button>
          </article>
        </div>
      </div>
    </section>
  );
};
