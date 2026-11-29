import React from 'react';
import type { LicenseRecord, Plan } from '../lib/storeApi';
import { CheckIcon, ShieldIcon } from './Icons';

const IDENTITY_FEATURES = [
  'Email or Google sign-in',
  'Cross-platform device linking',
  'Zero ads or analytics',
];

const SECURITY_GUARANTEES = [
  'Zero third-party tracking',
  'Verified Firebase licensing',
  'Signed installer downloads',
];

interface PricingSectionProps {
  plan: Plan;
  license: LicenseRecord | null;
  hasSession: boolean;
  onSignIn: () => void;
  onBuyPlan: (plan: Plan) => void;
}

export const PricingSection: React.FC<PricingSectionProps> = ({
  plan,
  license,
  hasSession,
  onSignIn,
  onBuyPlan,
}) => {
  const isActive = license?.status === 'active' && license.planId === plan.id;

  return (
    <section id="pricing" className="pricing-section">
      <div className="pricing-glow" aria-hidden="true" />

      <div className="container">
        <div className="section-header-block">
          <h2 className="section-display">PRICING</h2>
          <p className="section-lead">
            One annual pass across macOS, Windows, and Android.
          </p>
        </div>

        <div className="tiers-grid">
          <article className="tier-card tier-card--glass">
            <div>
              <h3 className="tier-name">ACCOUNT</h3>
              <div className="tier-price-row tabular-nums">
                <span className="tier-price">₹0</span>
                <span className="tier-cycle">/ FREE</span>
              </div>
              <p className="tier-summary">
                Create your ID and manage devices before activating a pass.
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
              onClick={onSignIn}
            >
              {hasSession ? 'ACCOUNT ACTIVE' : 'SIGN IN'}
            </button>
          </article>

          <article className="tier-card tier-card--growth">
            <div>
              <h3 className="tier-name">ANNUAL PASS</h3>
              <div className="tier-price-row tabular-nums">
                <span className="tier-price">₹{plan.priceInr}</span>
                <span className="tier-cycle">/ 1 YEAR · ${plan.priceUsd} USD</span>
              </div>
              <p className="tier-summary">
                365 days across macOS, Windows, and Android on up to {plan.maxDevices} devices.
              </p>
              <ul className="tier-list">
                {plan.features.slice(0, 3).map((feat) => (
                  <li key={feat}>
                    <CheckIcon size={15} />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              className="btn btn-light-invert btn-lg"
              style={{ width: '100%' }}
              onClick={() => onBuyPlan(plan)}
              disabled={isActive}
            >
              {isActive ? 'ACTIVE PASS' : `GET PASS — ₹${plan.priceInr}`}
            </button>
          </article>

          <article id="security" className="tier-card tier-card--glass">
            <div>
              <h3 className="tier-name">PRIVACY</h3>
              <div className="tier-price-row tabular-nums">
                <span className="tier-price">PRIVATE</span>
              </div>
              <p className="tier-summary">
                No ad networks, no telemetry, and direct encrypted settlement.
              </p>
              <ul className="tier-list">
                {SECURITY_GUARANTEES.map((item) => (
                  <li key={item}>
                    <ShieldIcon size={15} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <a
              href="#downloads"
              className="btn btn-glass btn-lg"
              style={{ width: '100%' }}
            >
              DOWNLOADS
            </a>
          </article>
        </div>
      </div>
    </section>
  );
};
