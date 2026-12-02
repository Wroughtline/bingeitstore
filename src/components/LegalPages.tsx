import React from 'react';
import { BingeWord, renderBingeWords } from './BingeWord';
import { CheckIcon, LockIcon, ShieldIcon } from './Icons';

export type LegalRoute =
  | '/'
  | '/privacy'
  | '/terms'
  | '/refund-policy'
  | '/shipping-policy'
  | '/contact';

export type LegalSubRoute = Exclude<LegalRoute, '/'>;

export interface LegalNavItem {
  path: LegalSubRoute;
  label: string;
  shortLabel: string;
  title: string;
}

export const LEGAL_ROUTES: LegalNavItem[] = [
  {
    path: '/privacy',
    label: 'PRIVACY POLICY',
    shortLabel: 'PRIVACY',
    title: 'Privacy Policy — BingeIt',
  },
  {
    path: '/terms',
    label: 'TERMS & CONDITIONS',
    shortLabel: 'TERMS',
    title: 'Terms & Conditions — BingeIt',
  },
  {
    path: '/refund-policy',
    label: 'CANCELLATION & REFUNDS',
    shortLabel: 'REFUNDS',
    title: 'Cancellation & Refund Policy — BingeIt',
  },
  {
    path: '/shipping-policy',
    label: 'DIGITAL DELIVERY',
    shortLabel: 'DELIVERY',
    title: 'Shipping & Digital Delivery Policy — BingeIt',
  },
  {
    path: '/contact',
    label: 'CONTACT US',
    shortLabel: 'CONTACT',
    title: 'Contact & Support — BingeIt',
  },
];

export function normalizeAppRoute(pathname: string): LegalRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const match = LEGAL_ROUTES.find((r) => r.path === clean);
  return match ? match.path : '/';
}

const LAST_UPDATED = 'December 1, 2026';

function getMerchantInfo() {
  const env = import.meta.env;
  const merchantName = (env.VITE_MERCHANT_NAME || 'BingeIt (Mohan Sharma)').trim();
  const supportEmail = (env.VITE_SUPPORT_EMAIL || 'mohanrajauria@gmail.com').trim();
  const supportPhone = (env.VITE_SUPPORT_PHONE || '').trim();
  const businessAddress = (env.VITE_BUSINESS_ADDRESS || '').trim();
  const runtimeOrigin =
    typeof window !== 'undefined' &&
    window.location.hostname !== '127.0.0.1' &&
    window.location.hostname !== 'localhost'
      ? window.location.origin
      : 'https://bingeitstore.vercel.app';
  const siteUrl = (env.VITE_APP_ORIGIN || runtimeOrigin).trim();

  return {
    merchantName,
    supportEmail,
    supportPhone,
    businessAddress,
    siteUrl,
  };
}

interface LegalPagesProps {
  route: LegalSubRoute;
  onNavigate: (path: string) => void;
}

export const LegalPageView: React.FC<LegalPagesProps> = ({ route, onNavigate }) => {
  const merchant = getMerchantInfo();

  const handleLink = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <section className="legal-shell" aria-label="Legal and compliance documentation">
      <div className="container legal-container">
        <div className="legal-topbar">
          <a href="/" className="btn btn-glass btn-sm" onClick={(e) => handleLink(e, '/')}>
            ← Back to Store
          </a>
          <nav className="legal-pills" aria-label="Compliance documents">
            {LEGAL_ROUTES.map((item) => (
              <a
                key={item.path}
                href={item.path}
                className={`legal-pill${route === item.path ? ' active' : ''}`}
                aria-current={route === item.path ? 'page' : undefined}
                onClick={(e) => handleLink(e, item.path)}
              >
                {item.shortLabel}
              </a>
            ))}
          </nav>
        </div>

        <article className="legal-document">
          <header className="legal-doc-header">
            <span className="legal-kicker">
              <BingeWord>BINGEIT</BingeWord> COMPLIANCE &amp; MERCHANT DISCLOSURES
            </span>
            {route === '/privacy' && (
              <>
                <h1 className="legal-title">Privacy Policy</h1>
                <p className="legal-lead">
                  How {merchant.merchantName} collects, processes, and protects account and payment
                  verification data for <BingeWord>BingeIt</BingeWord> desktop and mobile software licenses.
                </p>
              </>
            )}
            {route === '/terms' && (
              <>
                <h1 className="legal-title">Terms &amp; Conditions</h1>
                <p className="legal-lead">
                  Licensing terms, pricing transparency, acceptable use, and service conditions for
                  purchasing and using a <BingeWord>BingeIt</BingeWord> Annual Pass.
                </p>
              </>
            )}
            {route === '/refund-policy' && (
              <>
                <h1 className="legal-title">Cancellation &amp; Refund Policy</h1>
                <p className="legal-lead">
                  Clear rules for digital license cancellations, duplicate charge reversals,
                  technical failure refunds, and bank settlement timelines.
                </p>
              </>
            )}
            {route === '/shipping-policy' && (
              <>
                <h1 className="legal-title">Shipping &amp; Digital Delivery Policy</h1>
                <p className="legal-lead">
                  <BingeWord>BingeIt</BingeWord> is delivered exclusively as downloadable digital software and an active
                  account license — no physical shipments are required or dispatched.
                </p>
              </>
            )}
            {route === '/contact' && (
              <>
                <h1 className="legal-title">Contact &amp; Support</h1>
                <p className="legal-lead">
                  Official merchant contact channels, billing verification assistance, grievance
                  redressal, and technical support hours for <BingeWord>BingeIt</BingeWord>.
                </p>
              </>
            )}
            <div className="legal-meta-bar">
              <span>Effective Date: {LAST_UPDATED}</span>
              <span>Active Offer: Free 15-Day Launch Pass (Dec 1–15, 2026)</span>
              <span>Jurisdiction: India</span>
            </div>
          </header>

          {route === '/privacy' && (
            <div className="legal-sections">
              <section className="legal-block">
                <h2>1. Information We Collect</h2>
                <p>
                  When you register, sign in, or activate an Annual Pass on{' '}
                  <strong>{merchant.siteUrl}</strong>, we collect only the minimum information
                  necessary to provision and verify your software license:
                </p>
                <ul>
                  <li>
                    <strong>Account Identity:</strong> Your email address, display name (if using
                    Google Sign-In), and Firebase Authentication user identifier (UID).
                  </li>
                  <li>
                    <strong>License &amp; Order Metadata:</strong> Activation timestamp, expiry date
                    (365 days), assigned license key, Razorpay Order ID, and Razorpay Payment ID for
                    receipt verification and duplicate-charge prevention.
                  </li>
                  <li>
                    <strong>Security Logs:</strong> Standard HTTP request headers and server error
                    telemetry needed to prevent abuse, brute-force logins, and fraudulent download
                    requests.
                  </li>
                </ul>
              </section>

              <section className="legal-block">
                <h2>2. Payment Processing &amp; Zero Card Storage</h2>
                <p>
                  All payments in INR (₹69 per Annual Pass) are processed securely through{' '}
                  <strong>Razorpay Software Private Limited</strong> using PCI-DSS compliant checkout
                  infrastructure. <BingeWord>BingeIt</BingeWord> never sees, collects, or stores your debit/credit card
                  numbers, CVV, UPI PINs, or net-banking credentials on its servers.
                </p>
              </section>

              <section className="legal-block">
                <h2>3. Zero Ads &amp; Minimal Telemetry</h2>
                <p>
                  <BingeWord>BingeIt</BingeWord> does not sell, rent, or trade personal data, and contains no third-party
                  advertising SDKs or ad-targeting networks. The storefront uses standard Firebase
                  Analytics solely for aggregate page health and storefront diagnostics when
                  measurement is active.
                </p>
              </section>

              <section className="legal-block">
                <h2>4. Infrastructure &amp; Sub-Processors</h2>
                <ul>
                  <li>
                    <strong>Google Firebase Auth, Firestore &amp; Analytics:</strong> Stores
                    account credentials (Firebase Auth), signed-in user license records under strict
                    owner-only read rules (Cloud Firestore), and aggregate site metrics.
                  </li>
                  <li>
                    <strong>Razorpay:</strong> Handles payment collection, UPI/card authorization, and
                    webhook confirmation.
                  </li>
                  <li>
                    <strong>Vercel &amp; GitHub Releases:</strong> Hosts static web assets, API
                    endpoints, and cryptographically signed software installers.
                  </li>
                </ul>
              </section>

              <section className="legal-block">
                <h2>5. Security Safeguards &amp; Data Retention</h2>
                <p>
                  All web traffic uses HTTPS with HSTS enforcement and a strict Content Security
                  Policy. Server endpoints authenticate Firebase ID tokens before issuing
                  short-lived (15-minute) installer download sessions and validate payment webhooks
                  via HMAC-SHA256 signatures. License and order verification records are retained while
                  your account remains active or as required by applicable Indian tax and financial
                  regulations.
                </p>
              </section>

              <section className="legal-block">
                <h2>6. Your Rights &amp; Data Deletion</h2>
                <p>
                  You may request access to, correction of, or permanent deletion of your account and
                  associated profile data at any time by writing to{' '}
                  <a href={`mailto:${merchant.supportEmail}`}>{merchant.supportEmail}</a> from your
                  registered email address. Verified deletion requests are completed within 7
                  business days, except where minimal transaction IDs must be retained for statutory
                  accounting compliance.
                </p>
              </section>
            </div>
          )}

          {route === '/terms' && (
            <div className="legal-sections">
              <section className="legal-block">
                <h2>1. Agreement to Terms</h2>
                <p>
                  By creating an account, downloading installers, or purchasing an Annual Pass from{' '}
                  <strong>{merchant.merchantName}</strong> via <strong>{merchant.siteUrl}</strong>,
                  you agree to these Terms &amp; Conditions. If you are under 18 years of age, you
                  confirm that you have consent from a parent or legal guardian.
                </p>
              </section>

              <section className="legal-block">
                <h2>2. Software License Grant</h2>
                <p>
                  An active <BingeWord>BingeIt</BingeWord> Annual Pass grants you a personal, non-exclusive,
                  non-transferable, non-commercial license to install and run <BingeWord>BingeIt</BingeWord> on up to three
                  (3) personal devices across supported platforms (macOS, Windows, and Android) for
                  365 calendar days from activation.
                </p>
              </section>

              <section className="legal-block">
                <h2>3. Launch Access &amp; Subscription Terms</h2>
                <ul>
                  <li>
                    <strong>Free Account:</strong> Creating an account costs ₹0 and provides a personal Dashboard and referral link.
                  </li>
                  <li>
                    <strong>Free 15-Day Launch Pass (Dec 1 – Dec 15, 2026):</strong> Priced at <strong>₹0 INR</strong> for 15 calendar days of signed downloads across up to 3 personal devices. Online card/UPI billing is currently paused while migrating payment gateways.
                  </li>
                  <li>
                    <strong>Referral Bonus Extensions:</strong> Verified member invitations extend active licenses without recurring auto-debits or card mandates.
                  </li>
                </ul>
              </section>

              <section className="legal-block">
                <h2>4. Acceptable Use</h2>
                <p>You agree not to:</p>
                <ul>
                  <li>Resell, sublicense, or publicly redistribute licensed installers or keys.</li>
                  <li>
                    Attempt to bypass authentication checks, replay payment signatures, or overload
                    download proxy endpoints.
                  </li>
                  <li>
                    Use the client software in violation of applicable local laws or third-party
                    service terms.
                  </li>
                </ul>
              </section>

              <section className="legal-block">
                <h2>5. Availability, Updates &amp; Liability</h2>
                <p>
                  While <BingeWord>BingeIt</BingeWord> installers are signed and verified prior to release, software is
                  provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis. To the
                  maximum extent permitted by applicable law, {merchant.merchantName}&rsquo;s total
                  aggregate liability for any claim relating to the service is limited to the pass
                  fee paid by you (₹69 INR) during the preceding 12 months.
                </p>
              </section>

              <section className="legal-block">
                <h2>6. Governing Law &amp; Disputes</h2>
                <p>
                  These Terms &amp; Conditions are governed by the laws of India. Before initiating
                  formal proceedings, please contact{' '}
                  <a href={`mailto:${merchant.supportEmail}`}>{merchant.supportEmail}</a> so we can
                  resolve billing or technical issues promptly.
                </p>
              </section>
            </div>
          )}

          {route === '/refund-policy' && (
            <div className="legal-sections">
              <section className="legal-block">
                <h2>1. Digital Software Policy Overview</h2>
                <p>
                  <BingeWord>BingeIt</BingeWord> Annual Passes grant instant access to licensed desktop and mobile software
                  installers and an active account entitlement immediately after payment capture.
                  Because digital entitlements cannot be &ldquo;returned&rdquo; once consumed,
                  activations are normally final — subject to the fair refund protections below.
                </p>
              </section>

              <section className="legal-block">
                <h2>2. When You Are Eligible for a Full Refund</h2>
                <p>
                  We approve 100% refunds (₹69 INR) for requests submitted within{' '}
                  <strong>7 calendar days</strong> of the payment date in any of these scenarios:
                </p>
                <ul>
                  <li>
                    <strong>Duplicate Charge / Double Debit:</strong> Payment was debited twice for
                    the same order or accidental back-to-back transaction.
                  </li>
                  <li>
                    <strong>Failed Activation:</strong> Amount was debited from your bank/UPI account
                    but your <BingeWord>BingeIt</BingeWord> license did not activate and our support team could not restore
                    it within 48 hours.
                  </li>
                  <li>
                    <strong>Verified Compatibility / Technical Failure:</strong> The official macOS,
                    Windows, or Android build fails to launch on a documented supported operating
                    system and cannot be resolved by support.
                  </li>
                </ul>
              </section>

              <section className="legal-block">
                <h2>3. Cancellations Before Settlement</h2>
                <p>
                  Orders are non-recurring single annual purchases, so there is no subscription to
                  cancel in order to prevent future charges. If you wish to abandon an incomplete
                  checkout, simply close the Razorpay modal before authorizing UPI/card payment; no
                  charge is captured.
                </p>
              </section>

              <section className="legal-block">
                <h2>4. Refund Processing Timeline</h2>
                <ul>
                  <li>
                    <strong>How to Request:</strong> Email{' '}
                    <a href={`mailto:${merchant.supportEmail}`}>{merchant.supportEmail}</a> with your
                    registered email, Razorpay Order ID / Payment ID, and reason.
                  </li>
                  <li>
                    <strong>Review SLA:</strong> Requests are reviewed within 24–48 business hours.
                  </li>
                  <li>
                    <strong>Credit Timeframe:</strong> Once approved, refunds are initiated via
                    Razorpay to your <strong>original payment source</strong> and typically reflect in
                    your bank account, card statement, or UPI wallet within{' '}
                    <strong>5–7 business days</strong>.
                  </li>
                </ul>
              </section>
            </div>
          )}

          {route === '/shipping-policy' && (
            <div className="legal-sections">
              <section className="legal-block">
                <h2>1. Zero Physical Shipping</h2>
                <p>
                  <BingeWord>BingeIt</BingeWord> is strictly a <strong>digital software product</strong>. No physical CDs,
                  boxes, dongles, or printed media are manufactured, packaged, or couriered. Shipping
                  charges are always <strong>₹0</strong>.
                </p>
              </section>

              <section className="legal-block">
                <h2>2. Instant Fulfillment &amp; Delivery Mechanism</h2>
                <p>Upon successful payment confirmation via Razorpay:</p>
                <ul>
                  <li>
                    <strong>Instant Entitlement:</strong> Your Firebase account is upgraded to
                    Active Annual Pass status typically within <strong>1–5 seconds</strong>.
                  </li>
                  <li>
                    <strong>Installer Access:</strong> The{' '}
                    <a href="/#downloads" onClick={(e) => handleLink(e, '/')}>
                      Downloads section
                    </a>{' '}
                    immediately unlocks authenticated downloads for <code>BingeIt-macOS.dmg</code>,{' '}
                    <code>BingeIt-Windows-Setup.exe</code>, and <code>BingeIt-Android.apk</code>{' '}
                    using time-limited (15-minute) signed URLs.
                  </li>
                  <li>
                    <strong>Direct Client Activation:</strong> Signing in with the same account
                    inside <BingeWord>BingeIt</BingeWord> syncs your active license automatically without manual license-file
                    shipping.
                  </li>
                </ul>
              </section>

              <section className="legal-block">
                <h2>3. Delayed Webhook or Non-Delivery</h2>
                <p>
                  If your bank confirms a debit (such as during rare UPI network delays) and the
                  Downloads hub does not unlock within 5 minutes, open the checkout dialog or reload
                  while signed in, or email{' '}
                  <a href={`mailto:${merchant.supportEmail}`}>{merchant.supportEmail}</a> with your
                  Razorpay Payment ID for immediate manual verification and provisioning.
                </p>
              </section>
            </div>
          )}

          {route === '/contact' && (
            <div className="legal-sections">
              <div className="contact-cards-grid">
                <div className="glass-card contact-card">
                  <div className="contact-card-head">
                    <ShieldIcon size={18} />
                    <h2>Merchant &amp; Support Desk</h2>
                  </div>
                  <dl className="contact-dl">
                    <div>
                      <dt>Operating Entity</dt>
                      <dd>{renderBingeWords(merchant.merchantName)}</dd>
                    </div>
                    <div>
                      <dt>Support Email</dt>
                      <dd>
                        <a href={`mailto:${merchant.supportEmail}`}>{merchant.supportEmail}</a>
                      </dd>
                    </div>
                    {merchant.supportPhone && (
                      <div>
                        <dt>Support Phone</dt>
                        <dd>
                          <a href={`tel:${merchant.supportPhone.replace(/\s+/g, '')}`}>
                            {merchant.supportPhone}
                          </a>
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>Operating Location</dt>
                      <dd>{merchant.businessAddress || 'Digital Software Operations · India'}</dd>
                    </div>
                  </dl>
                </div>

                <div className="glass-card contact-card">
                  <div className="contact-card-head">
                    <LockIcon size={18} />
                    <h2>Billing &amp; Grievance SLA</h2>
                  </div>
                  <ul className="contact-checklist">
                    <li>
                      <CheckIcon size={15} />
                      <span>Support Hours: Mon – Sat, 10:00 AM – 7:00 PM IST</span>
                    </li>
                    <li>
                      <CheckIcon size={15} />
                      <span>Response Time: Within 24–48 business hours</span>
                    </li>
                    <li>
                      <CheckIcon size={15} />
                      <span>Include your registered email &amp; Razorpay Payment ID for billing issues</span>
                    </li>
                    <li>
                      <CheckIcon size={15} />
                      <span>Privacy &amp; data-deletion inquiries resolved within 7 business days</span>
                    </li>
                  </ul>
                </div>
              </div>

              <section className="legal-block">
                <h2>Grievance Redressal</h2>
                <p>
                  For unresolved payment disputes, compliance verification queries, or privacy
                  requests, address your email with subject line{' '}
                  <code>[Grievance / Billing] BingeIt</code> to{' '}
                  <a href={`mailto:${merchant.supportEmail}`}>{merchant.supportEmail}</a>.
                  All compliance documents above apply directly to transactions completed on{' '}
                  <strong>{merchant.siteUrl}</strong>.
                </p>
              </section>
            </div>
          )}
        </article>
      </div>
    </section>
  );
};
