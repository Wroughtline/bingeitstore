import React, { useRef } from 'react';
import {
  formatOfferWindow,
  isClientLicenseActive,
  type HealthStatus,
  type LicenseRecord,
  type LicenseSummary,
  type Plan,
} from '../lib/storeApi';
import { usePathHighlight } from '../lib/usePathHighlight';
import { BingeWord } from './BingeWord';
import { CheckIcon } from './Icons';

interface PricingSectionProps {
  plan: Plan;
  health: HealthStatus | null;
  license: LicenseRecord | null;
  licenseSummary?: LicenseSummary | null;
  promoClaimed?: boolean;
  claimHighlightKey?: number;
  onClaimOffer: () => void;
  onBuyPlan: (plan: Plan) => void;
  onOpenDashboard: () => void;
}

export const PricingSection: React.FC<PricingSectionProps> = ({
  plan,
  health,
  license,
  licenseSummary = null,
  promoClaimed = false,
  claimHighlightKey = 0,
  onClaimOffer,
  onBuyPlan,
  onOpenDashboard,
}) => {
  const offer = health?.offer;
  const gatewayActive = Boolean(health?.razorpayConfigured || health?.stripeConfigured || health?.sandboxMode);
  // Default to showing the Dec 1-31 launch offer before /api/health resolves so initial paint never flashes pricing.
  const showLaunchOffer = offer ? Boolean(offer.active || offer.upcoming || !gatewayActive) : true;
  const offerActive = offer ? offer.active : true;
  const promoDays = offer?.durationDays ?? 15;
  const offerWindow = formatOfferWindow(offer);
  const isActive = isClientLicenseActive(license, licenseSummary);
  const usedLaunchOffer = Boolean(promoClaimed || (license?.provider === 'dec_launch_offer' && !isActive && license?.expiresAt));
  const claimBtnRef = useRef<HTMLButtonElement>(null);
  const { blinking: claimBlinking, stopBlinking: stopClaimBlink } = usePathHighlight(
    claimBtnRef,
    claimHighlightKey,
    Boolean(showLaunchOffer && !isActive && offerActive && !usedLaunchOffer)
  );

  const offerFeatures = [
    `${promoDays} days free access · macOS, Windows & Android`,
    `Claim window: ${offerWindow.longRange} (up to ${offer?.maxDevices ?? 3} devices)`,
    'Strict 15-day launch license · no card required',
  ];

  return (
    <section id="pricing" className="pricing-section">
      <div className="pricing-glow" aria-hidden="true" />

      <div className="container">
        <div className="section-header-block">
          <h2 className="section-display">{showLaunchOffer ? 'LAUNCH OFFER' : 'PRICING'}</h2>
          <p className="section-lead">
            {showLaunchOffer ? (
              <>
                Enjoy <BingeWord>BingeIt</BingeWord> free for {promoDays} days across macOS, Windows, and Android.
              </>
            ) : (
              'One pass across macOS, Windows, and Android.'
            )}
          </p>
        </div>

        <div className="tiers-grid tiers-grid--single">
          <article className="tier-card tier-card--growth">
            <div>
              <h3 className="tier-name">
                {showLaunchOffer ? `${promoDays}-DAY LAUNCH PASS` : 'ANNUAL PASS'}
              </h3>
              <div className="tier-price-row tabular-nums">
                <span className="tier-price">{showLaunchOffer ? '₹0' : `₹${plan.priceInr}`}</span>
                <span className="tier-cycle">
                  {showLaunchOffer
                    ? `/ ${promoDays} DAYS · ${offerWindow.shortRange.toUpperCase()}`
                    : `/ 1 YEAR · $${plan.priceUsd} USD`}
                </span>
              </div>
              <p className="tier-summary">
                {showLaunchOffer
                  ? `Full native access for ${promoDays} days across desktop and mobile — limited ${offerWindow.shortRange} launch offer.`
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
              usedLaunchOffer ? (
                <button
                  type="button"
                  className="btn btn-light-invert btn-lg"
                  style={{ width: '100%' }}
                  onClick={gatewayActive ? () => onBuyPlan(plan) : onOpenDashboard}
                >
                  {gatewayActive ? `GET ANNUAL PASS — ₹${plan.priceInr}` : 'ALREADY CLAIMED · OPEN DASHBOARD'}
                </button>
              ) : (
                <button
                  ref={claimBtnRef}
                  type="button"
                  className={`btn btn-light-invert btn-lg${claimBlinking ? ' btn-path-blink' : ''}`}
                  style={{ width: '100%' }}
                  disabled={Boolean(offer && !offer.active)}
                  onClick={() => {
                    stopClaimBlink();
                    onClaimOffer();
                  }}
                >
                  {offerActive
                    ? `CLAIM FREE ${promoDays}-DAY PASS`
                    : offer?.upcoming
                      ? `OPENS ${offerWindow.startLabel.toUpperCase()}`
                      : 'OFFER ENDED (USE PASS KEY)'}
                </button>
              )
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
        </div>
      </div>
    </section>
  );
};
