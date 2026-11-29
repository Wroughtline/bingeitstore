import { useCallback, useEffect, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { CheckoutModal } from './components/CheckoutModal';
import { DownloadsPanel } from './components/DownloadsPanel';
import { BrandMark, CheckIcon, PlatformIcon, ShieldIcon } from './components/Icons';
import { signOutAccount, subscribeAuth, type AuthSession } from './lib/firebase';
import {
  fetchDownloads,
  fetchHealth,
  fetchLicenseStatus,
  verifyCheckoutPayment,
  type DownloadArtifact,
  type HealthStatus,
  type LicenseRecord,
  type Plan,
} from './lib/storeApi';

const DEFAULT_PLANS: Plan[] = [
  {
    id: 'personal',
    name: 'Personal License',
    priceUsd: 19,
    priceInr: 799,
    maxDevices: 3,
    summary: 'Single user across macOS, Windows, and Android.',
    features: [
      'macOS Universal, Windows x64/x86 & Android APK',
      'Activate up to 3 personal devices',
      'Signed v3.6+ desktop & mobile app updates',
      'Ad-free playback & local offline downloader',
    ],
  },
  {
    id: 'pro',
    name: 'Pro All-Device',
    priceUsd: 39,
    priceInr: 1499,
    maxDevices: 5,
    summary: 'Extended device slots with priority release builds.',
    features: [
      'Everything in Personal License',
      'Up to 5 concurrent family or studio devices',
      'Priority GitHub release mirror & early patches',
      'Lifetime license key linked to your Firebase login',
    ],
  },
];

const PLATFORM_TARGETS = [
  { name: 'macOS', detail: 'Universal .dmg & .zip (arm64 + Intel)', version: 'v3.6.0' },
  { name: 'Windows', detail: 'Portable Static EXE (x64 & x86)', version: 'v3.6.0' },
  { name: 'Android', detail: 'Signed Release APK (minSdk 24)', version: 'v3.6.0' },
];

export function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [license, setLicense] = useState<LicenseRecord | null>(null);
  const [artifacts, setArtifacts] = useState<DownloadArtifact[]>([]);
  const [loadingPortal, setLoadingPortal] = useState(false);
  const [portalError, setPortalError] = useState('');

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'signin' | 'signup'>('signin');
  const [checkoutPlan, setCheckoutPlan] = useState<Plan | null>(null);
  const [pendingCheckoutPlan, setPendingCheckoutPlan] = useState<Plan | null>(null);

  useEffect(() => {
    fetchHealth().then(setHealth).catch(() => {});
    return subscribeAuth(setSession);
  }, []);

  const syncPortalState = useCallback(async (activeSession: AuthSession | null) => {
    if (!activeSession) {
      setLicense(null);
      setArtifacts([]);
      setPortalError('');
      return;
    }
    setLoadingPortal(true);
    setPortalError('');
    try {
      const licRes = await fetchLicenseStatus(activeSession);
      setLicense(licRes.license);
      if (licRes.licensed) {
        const dlRes = await fetchDownloads(activeSession);
        setArtifacts(dlRes.artifacts);
      } else {
        setArtifacts([]);
      }
    } catch (err) {
      setPortalError(err instanceof Error ? err.message : 'Could not load account status.');
    } finally {
      setLoadingPortal(false);
    }
  }, []);

  useEffect(() => {
    syncPortalState(session);
  }, [session, syncPortalState]);

  // Complete Stripe redirect returns (?checkout=success&provider=stripe&session_id=...)
  useEffect(() => {
    if (!session) return;
    const params = new URLSearchParams(window.location.search);
    const sid = params.get('session_id');
    const provider = params.get('provider');
    const planId = params.get('plan') || 'personal';
    if (params.get('checkout') === 'success' && provider === 'stripe' && sid) {
      verifyCheckoutPayment(session, { provider: 'stripe', sessionId: sid, planId })
        .then(() => {
          window.history.replaceState({}, '', window.location.pathname);
          syncPortalState(session);
        })
        .catch((err) => {
          setPortalError(err instanceof Error ? err.message : 'Stripe verification failed.');
        });
    }
  }, [session, syncPortalState]);

  const plans = health?.plans?.length ? health.plans : DEFAULT_PLANS;

  function openBuyFlow(plan: Plan) {
    if (!session) {
      setPendingCheckoutPlan(plan);
      setAuthInitialMode('signup');
      setAuthModalOpen(true);
      return;
    }
    setCheckoutPlan(plan);
  }

  return (
    <>
      <header className="site-header">
        <div className="container nav-inner">
          <a href="#" className="brand">
            <BrandMark />
            <span>NetMirror</span>
          </a>

          <nav className="nav-links" aria-label="Primary">
            <a href="#pricing" className="nav-link">
              Pricing
            </a>
            <a href="#downloads" className="nav-link">
              Downloads
            </a>
          </nav>

          <div className="nav-actions">
            {session ? (
              <>
                <span className={`pill nav-email-pill ${license?.status === 'active' ? 'pill-ok' : ''}`}>
                  {session.email}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => signOutAccount()}
                >
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setAuthInitialMode('signin');
                    setAuthModalOpen(true);
                  }}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => openBuyFlow(plans[0])}
                >
                  Buy License
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        <section className="section">
          <div className="container hero-grid">
            <div>
              <h1 className="hero-title">
                Minimal native streaming across Mac, Windows, and Android.
              </h1>
              <p className="hero-copy">
                Purchase one license linked to your Firebase account. Sign in inside NetMirror on any supported platform to unlock playback, offline downloads, and automatic updates.
              </p>
              <div className="hero-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={() => openBuyFlow(plans[0])}
                >
                  Get NetMirror — ${plans[0].priceUsd}
                </button>
                <a href="#downloads" className="btn btn-secondary btn-lg">
                  {session && license?.status === 'active' ? 'Open Downloads' : 'Sign In & Download'}
                </a>
              </div>
              <div className="hero-meta">
                <span className="hero-meta-item">
                  <ShieldIcon />
                  Firebase-verified app access
                </span>
                <span className="hero-meta-item">
                  <CheckIcon />
                  Signed macOS, Windows &amp; Android builds
                </span>
              </div>
            </div>

            <aside className="surface-card" aria-label="Supported builds">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 15 }}>Release Artifacts</strong>
                <span className="pill mono tabular-nums">v3.6.0</span>
              </div>
              <div className="release-list">
                {PLATFORM_TARGETS.map((item) => (
                  <div className="release-row" key={item.name}>
                    <div className="release-row-left">
                      <PlatformIcon platform={item.name} />
                      <div>
                        <div className="release-platform">{item.name}</div>
                        <div className="release-arch">{item.detail}</div>
                      </div>
                    </div>
                    <span className="pill mono tabular-nums">{item.version}</span>
                  </div>
                ))}
              </div>
            </aside>
          </div>
        </section>

        <section id="pricing" className="section">
          <div className="container">
            <div className="section-head">
              <div>
                <h2 className="section-title">Choose your license</h2>
                <p className="section-sub">
                  Your license attaches directly to your login email. Both Razorpay and Stripe gateways unlock access immediately upon verification.
                </p>
              </div>
            </div>

            <div className="plans-grid">
              {plans.map((plan, idx) => (
                <div
                  key={plan.id}
                  className={`plan-card ${idx === 1 ? 'plan-card-featured' : ''}`}
                >
                  <div>
                    <div className="plan-head">
                      <h3 className="plan-name">{plan.name}</h3>
                      {idx === 1 && <span className="pill pill-accent">All Devices</span>}
                    </div>
                    <div className="plan-price-row tabular-nums">
                      <span className="plan-price">${plan.priceUsd}</span>
                      <span className="plan-alt-price">/ ₹{plan.priceInr} one-time</span>
                    </div>
                    <p className="section-sub" style={{ marginBottom: 20 }}>
                      {plan.summary}
                    </p>
                    <ul className="plan-features">
                      {plan.features.map((feat) => (
                        <li key={feat}>
                          <CheckIcon />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    className={`btn btn-lg ${idx === 1 ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ width: '100%' }}
                    onClick={() => openBuyFlow(plan)}
                    disabled={license?.status === 'active' && license.planId === plan.id}
                  >
                    {license?.status === 'active' && license.planId === plan.id
                      ? 'Current Active Plan'
                      : `Buy ${plan.name}`}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="downloads" className="section">
          <div className="container">
            <div className="section-head">
              <div>
                <h2 className="section-title">Downloads &amp; app activation</h2>
                <p className="section-sub">
                  Authenticated accounts with an active license download official builds here and unlock the desktop and Android NetMirror apps using the same credentials.
                </p>
              </div>
            </div>

            <DownloadsPanel
              session={session}
              loading={loadingPortal}
              license={license}
              artifacts={artifacts}
              error={portalError}
              onRequestAuth={() => {
                setAuthInitialMode('signin');
                setAuthModalOpen(true);
              }}
              onChoosePlan={() => {
                const el = document.getElementById('pricing');
                el?.scrollIntoView({ behavior: 'smooth' });
              }}
              onRefresh={() => syncPortalState(session)}
            />
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>NetMirror Distribution Portal · macOS, Windows, Android</span>
          <span className="mono">Firebase Auth + Licensed Binary Gate</span>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        initialMode={authInitialMode}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingCheckoutPlan(null);
        }}
        onSuccess={() => {
          if (pendingCheckoutPlan) {
            const p = pendingCheckoutPlan;
            setPendingCheckoutPlan(null);
            setCheckoutPlan(p);
          }
        }}
      />

      <CheckoutModal
        plan={checkoutPlan}
        session={session}
        health={health}
        onClose={() => setCheckoutPlan(null)}
        onActivated={(activated) => {
          setLicense(activated);
          syncPortalState(session);
        }}
      />
    </>
  );
}

export default App;
