import React, { useState } from 'react';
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
  const [passes, setPasses] = useState(3);
  const [currency, setCurrency] = useState<'USD' | 'INR'>('INR');

  const isActive = license?.status === 'active' && license.planId === plan.id;
  const totalInr = passes * plan.priceInr;
  const totalUsd = passes * plan.priceUsd;
  const totalDevices = passes * plan.maxDevices;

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

        <div className="calculator-box" aria-label="Capacity estimator">
          <div>
            <div className="calc-head">
              <h3 className="calc-title">CAPACITY ESTIMATOR</h3>
              <div className="currency-toggle" role="group" aria-label="Currency">
                <button
                  type="button"
                  className={`currency-btn ${currency === 'INR' ? 'currency-btn--active' : ''}`}
                  onClick={() => setCurrency('INR')}
                >
                  INR ₹
                </button>
                <button
                  type="button"
                  className={`currency-btn ${currency === 'USD' ? 'currency-btn--active' : ''}`}
                  onClick={() => setCurrency('USD')}
                >
                  USD $
                </button>
              </div>
            </div>

            <div className="calc-slider-wrap">
              <div className="calc-slider-labels tabular-nums">
                <label htmlFor="pass-capacity-slider">PASSES: {passes}</label>
                <span>{totalDevices} DEVICES</span>
              </div>
              <input
                id="pass-capacity-slider"
                type="range"
                min={1}
                max={24}
                step={1}
                value={passes}
                aria-valuetext={`${passes} passes for ${totalDevices} devices, ${currency === 'USD' ? `$${totalUsd}` : `₹${totalInr}`}`}
                onChange={(e) => setPasses(Number(e.target.value))}
                className="calc-slider"
              />
            </div>
          </div>

          <div className="calc-output">
            <span className="tier-label">ESTIMATED TOTAL</span>
            <div className="calc-price-display tabular-nums" aria-live="polite">
              {currency === 'USD' ? `$${totalUsd}` : `₹${totalInr}`}
            </div>
            <div className="calc-sub-display tabular-nums">
              {currency === 'USD'
                ? `₹${totalInr} INR · ${totalDevices} DEVICES`
                : `$${totalUsd} USD · ${totalDevices} DEVICES`}
            </div>
            <button
              type="button"
              className="btn btn-gradient"
              onClick={() => onBuyPlan(plan)}
              disabled={isActive}
            >
              {isActive ? 'PASS ACTIVE' : `GET PASS — ₹${plan.priceInr}`}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
