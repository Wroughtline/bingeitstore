import React from 'react';
import type { HealthStatus, LicenseRecord, Plan } from '../lib/storeApi';
import { CheckIcon, GiftIcon, ShieldIcon, UsersIcon } from './Icons';

const IDENTITY_FEATURES = [
  'Google or verified email sign-in',
  'Personal referral code & dashboard',
  'Zero ads or tracking telemetry',
];

interface PricingSectionProps {
  plan: Plan;
  health: HealthStatus | null;
  license: LicenseRecord | null;
  hasSession: boolean;
  onSignIn: () => void;
  onClaimOffer: () => void;
  onBuyPlan: (plan: Plan) => void;
  onOpenDashboard: () => void;
}

export const PricingSection: React.FC<PricingSectionProps> = ({
  plan,
  health,
  license,
  hasSession,
  onSignIn,
  onClaimOffer,
  onBuyPlan,
  onOpenDashboard,
}) => {
  const offer = health?.offer;
  const referrals = health?.referrals;
  const gatewayActive = Boolean(health?.razorpayConfigured || health?.stripeConfigured || health?.sandboxMode);
  // Default to showing the Dec 1-15 launch offer before /api/health resolves so initial paint never flashes pricing.
  const showLaunchOffer = offer ? Boolean(offer.active || offer.upcoming || !gatewayActive) : true;
  const offerActive = offer ? offer.active : true;
  const promoDays = offer?.durationDays ?? 15;
  const requiresPaid = referrals?.requiresPaidUpgrade ?? true;
  const referrerDays = referrals?.referrerBonusDays ?? 7;
  const refereeDays = referrals?.refereeBonusDays ?? 0;
  const isActive = license?.status === 'active';

  const offerFeatures = [
    `${promoDays} days free access · macOS, Windows & Android`,
    `Claim window: Dec 1 – Dec 15, 2026 (up to ${offer?.maxDevices ?? 3} devices)`,
    'Strict 15-day launch license · no card required',
  ];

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
    <section id="pricing" className="pricing-section">
      <div className="pricing-glow" aria-hidden="true" />

      <div className="container">
        <div className="section-header-block">
          <div>
            {showLaunchOffer && (
              <span className="pill pill-bronze" style={{ marginBottom: 12 }}>
                <GiftIcon size={12} />
                {offerActive
                  ? `DEC 1 – DEC 15, 2026 · ${promoDays}-DAY FREE LAUNCH PASS LIVE`
                  : offer?.upcoming
                    ? `LAUNCHES DEC 1, 2026 · ${promoDays}-DAY FREE PASS`
                    : 'DEC 1–15 LAUNCH WINDOW CLOSED'}
              </span>
            )}
            <h2 className="section-display">{showLaunchOffer ? 'LAUNCH OFFER' : 'PRICING'}</h2>
          </div>
          <p className="section-lead">
            {showLaunchOffer
              ? `Enjoy BingeIt free for ${promoDays} days across macOS, Windows, and Android, plus earn bonus days by inviting friends.`
              : 'One pass across macOS, Windows, and Android.'}
          </p>
        </div>

        <div className="tiers-grid">
          <article className="tier-card tier-card--glass">
            <div>
              <h3 className="tier-name">BINGEIT ID</h3>
              <div className="tier-price-row tabular-nums">
                <span className="tier-price">₹0</span>
                <span className="tier-cycle">/ ACCOUNT</span>
              </div>
              <p className="tier-summary">
                Create your verified ID and track devices, keys, and referrals in Dashboard.
              </p>
              <ul className="tier-list">
                {IDENTITY_FEATURES.map((feat) => (
                  <li key={feat}>
                    <CheckIcon size={15} />
                    <span>{feat}</span>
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
              {hasSession ? 'OPEN DASHBOARD' : 'SIGN IN / SIGN UP'}
            </button>
          </article>

          <article className="tier-card tier-card--growth">
            <div>
              <h3 className="tier-name">
                {showLaunchOffer ? `${promoDays}-DAY LAUNCH PASS` : 'ANNUAL PASS'}
              </h3>
              <div className="tier-price-row tabular-nums">
                <span className="tier-price">{showLaunchOffer ? '₹0' : `₹${plan.priceInr}`}</span>
                <span className="tier-cycle">
                  {showLaunchOffer ? `/ ${promoDays} DAYS · DEC 1–15` : `/ 1 YEAR · $${plan.priceUsd} USD`}
                </span>
              </div>
              <p className="tier-summary">
                {showLaunchOffer
                  ? `Full native access for ${promoDays} days across desktop and mobile — limited Dec 1–15 launch offer.`
                  : `365 days across macOS, Windows, and Android on up to ${plan.maxDevices} devices.`}
              </p>
              <ul className="tier-list">
                {(showLaunchOffer ? offerFeatures : plan.features.slice(0, 3)).map((feat) => (
                  <li key={feat}>
                    <CheckIcon size={15} />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            {isActive ? (
              <button
                type="button"
                className="btn btn-light-invert btn-lg"
                style={{ width: '100%' }}
                onClick={onOpenDashboard}
              >
                ACTIVE · VIEW IN DASHBOARD
              </button>
            ) : showLaunchOffer ? (
              <button
                type="button"
                className="btn btn-light-invert btn-lg"
                style={{ width: '100%' }}
                disabled={Boolean(offer && !offer.active)}
                onClick={onClaimOffer}
              >
                {offerActive
                  ? `CLAIM FREE ${promoDays}-DAY PASS`
                  : offer?.upcoming
                    ? 'OPENS DEC 1, 2026'
                    : 'OFFER ENDED (USE PASS KEY)'}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-light-invert btn-lg"
                style={{ width: '100%' }}
                onClick={() => onBuyPlan(plan)}
              >
                GET PASS — ₹{plan.priceInr}
              </button>
            )}
          </article>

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
