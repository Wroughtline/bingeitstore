import React, { useState } from 'react';
import type { LicenseRecord, Plan } from '../lib/storeApi';
import { CheckIcon, ShieldIcon } from './Icons';

const IDENTITY_FEATURES = [
  'Create or link your Firebase Auth account',
  'Verify hardware compatibility across macOS, Windows & Android',
  'Inspect active license expiration and registered passes',
  'Zero tracking scripts, cookies, or telemetry pixels',
];

const SECURITY_GUARANTEES = [
  'Zero third-party trackers or ad networks anywhere on store',
  'Server-verified Firebase ID tokens on every licensed route',
  'Razorpay HMAC-SHA256 + REST order/amount cross-check',
  'Owner-only Firestore rules & 15-min signed GitHub binaries',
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
          <h2 className="section-display">ACCESS &amp; PRICING</h2>
          <div className="section-deck">
            <p className="section-lead">
              One straightforward annual pass unlocks every NetMirror native build across macOS Universal, Windows x64/x86, and Android. Settled directly through Razorpay or Stripe.
            </p>
            <span className="pill">INSTANT LICENSE ACTIVATION</span>
          </div>
        </div>

        <div className="tiers-grid">
          {/* Left Side Card: Glassmorphism */}
          <article className="tier-card tier-card--glass">
            <div>
              <h3 className="tier-name">IDENTITY</h3>
              <div className="tier-price-row tabular-nums">
                <span className="tier-price">₹0</span>
                <span className="tier-cycle">/ FREE FOREVER</span>
              </div>
              <p className="tier-summary">
                Authenticate via Email or Google to inspect builds and link your devices before upgrading.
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
              {hasSession ? 'ACCOUNT ACTIVE' : 'CREATE FREE ID'}
            </button>
          </article>

          {/* Center Growth Card: White Surface, Dark Ink, Scale 1.05 */}
          <article className="tier-card tier-card--growth">
            <div>
              <h3 className="tier-name">{plan.name}</h3>
              <div className="tier-price-row tabular-nums">
                <span className="tier-price">₹{plan.priceInr}</span>
                <span className="tier-cycle">/ 1 YEAR · ${plan.priceUsd} USD</span>
              </div>
              <p className="tier-summary">
                {plan.summary} Covers up to {plan.maxDevices} personal devices under one account.
              </p>
              <ul className="tier-list">
                {plan.features.map((feat) => (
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
              {isActive ? 'ACTIVE 1-YEAR PASS' : `GET PASS — ₹${plan.priceInr}`}
            </button>
          </article>

          {/* Right Side Card: Glassmorphism */}
          <article id="security" className="tier-card tier-card--glass">
            <div>
              <h3 className="tier-name">ZERO-LOG VAULT</h3>
              <div className="tier-price-row tabular-nums">
                <span className="tier-price">0</span>
                <span className="tier-cycle">TRACKERS STORED</span>
              </div>
              <p className="tier-summary">
                Minimalist data footprint: only your Firebase UID, email, expiry timestamp, and order ID are stored.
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
              INSPECT PORTAL
            </a>
          </article>
        </div>

        {/* Glass-morphism Price Calculator (#1A0B2E, 32px border-radius) */}
        <div className="calculator-box" aria-label="Multi-pass capacity calculator">
          <div>
            <div className="calc-head">
              <h3 className="calc-title">MULTI-SEAT CAPACITY CALCULATOR</h3>
              <div className="currency-toggle" role="group" aria-label="Calculator currency">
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

            <p className="section-lead" style={{ fontSize: '1rem' }}>
              Estimate annual coverage for extra household accounts or multi-device teams. Each ₹{plan.priceInr} (${plan.priceUsd}) annual license activates {plan.maxDevices} devices for 365 days.
            </p>

            <div className="calc-slider-wrap">
              <div className="calc-slider-labels tabular-nums">
                <label htmlFor="pass-capacity-slider">ANNUAL PASSES: {passes}</label>
                <span>{totalDevices} TOTAL DEVICES</span>
              </div>
              <input
                id="pass-capacity-slider"
                type="range"
                min={1}
                max={24}
                step={1}
                value={passes}
                aria-valuetext={`${passes} annual passes for ${totalDevices} devices, ${currency === 'USD' ? `$${totalUsd}` : `₹${totalInr}`}`}
                onChange={(e) => setPasses(Number(e.target.value))}
                className="calc-slider"
              />
            </div>
          </div>

          <div className="calc-output">
            <span className="tier-label">ESTIMATED ANNUAL TOTAL</span>
            <div className="calc-price-display tabular-nums" aria-live="polite">
              {currency === 'USD' ? `$${totalUsd}` : `₹${totalInr}`}
            </div>
            <div className="calc-sub-display tabular-nums">
              {currency === 'USD'
                ? `₹${totalInr} INR EQUIVALENT · ${totalDevices} DEVICES`
                : `$${totalUsd} USD EQUIVALENT · ${totalDevices} DEVICES`}
            </div>
            <button
              type="button"
              className="btn btn-gradient btn-lg"
              onClick={() => onBuyPlan(plan)}
              disabled={isActive}
            >
              {isActive ? 'YOUR PASS IS ACTIVE' : `ACTIVATE 1 PASS — ₹${plan.priceInr}`}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
