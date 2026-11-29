import { useCallback, useEffect, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { CaptureLightbox } from './components/CaptureLightbox';
import { CaptureShowcase } from './components/CaptureShowcase';
import { CheckoutModal } from './components/CheckoutModal';
import { DownloadsPanel } from './components/DownloadsPanel';
import { BrandMark, PlatformIcon } from './components/Icons';
import { PricingSection } from './components/PricingSection';
import { RolodexHero, type CaptureItem } from './components/RolodexHero';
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
    name: 'Annual License',
    priceUsd: 1,
    priceInr: 69,
    durationDays: 365,
    billingCycle: '1 Year',
    maxDevices: 3,
    summary: 'Full access for 1 year across macOS, Windows, and Android.',
    features: [
      'macOS Universal, Windows x64/x86 & Android APK',
      'Valid for 1 full year (365 days) · up to 3 devices',
      'Signed v3.6+ app updates & ad-free streaming',
      'Instant Razorpay UPI, cards & netbanking activation',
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
  const [inspectedCapture, setInspectedCapture] = useState<CaptureItem | null>(null);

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
  const activePlan = plans[0];
  const hasActiveLicense = license?.status === 'active';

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
      <a href="#main-content" className="skip-link">
        SKIP TO CONTENT
      </a>

      <header className="site-header">
        <div className="nav-inner">
          <a href="#" className="brand">
            <BrandMark />
            <span>NETMIRROR</span>
            <span className="live-dot" title="Live v3.6.0 distribution" aria-hidden="true" />
          </a>

          <nav className="nav-links" aria-label="Primary">
            <a href="#captures" className="nav-link">
              CAPTURES
            </a>
            <a href="#pricing" className="nav-link">
              PRICING
            </a>
            <a href="#downloads" className="nav-link">
              PORTAL
            </a>
          </nav>

          <div className="nav-actions">
            {session ? (
              <>
                <span className={`pill nav-email-pill ${hasActiveLicense ? 'pill-ok' : ''}`}>
                  {session.email}
                </span>
                <button
                  type="button"
                  className="btn btn-nav-plain"
                  onClick={() => signOutAccount()}
                >
                  SIGN OUT
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-nav-plain btn-nav-signin"
                  onClick={() => {
                    setAuthInitialMode('signin');
                    setAuthModalOpen(true);
                  }}
                >
                  SIGN IN
                </button>
                <button
                  type="button"
                  className="btn btn-gradient"
                  onClick={() => openBuyFlow(activePlan)}
                >
                  GET PASS
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main-content">
        <RolodexHero
          priceInr={activePlan.priceInr}
          hasActiveLicense={hasActiveLicense}
          onPrimaryAction={() => {
            if (hasActiveLicense) {
              document.getElementById('downloads')?.scrollIntoView({ behavior: 'smooth' });
            } else {
              openBuyFlow(activePlan);
            }
          }}
          onInspectCapture={setInspectedCapture}
        />

        <CaptureShowcase onInspectCapture={setInspectedCapture} />

        <PricingSection
          plan={activePlan}
          license={license}
          hasSession={Boolean(session)}
          onSignIn={() => {
            setAuthInitialMode('signin');
            setAuthModalOpen(true);
          }}
          onBuyPlan={openBuyFlow}
        />

        <section id="downloads" className="editorial-section">
          <div className="container">
            <div className="section-header-block">
              <h2 className="section-display">PORTAL &amp; BUILDS</h2>
              <div className="section-deck">
                <p className="section-lead">
                  Authenticated accounts with an active license download signed builds below and unlock the macOS, Windows, and Android clients using the same credentials.
                </p>
                <span className="pill mono tabular-nums">RELEASE V3.6.0</span>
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
                document.getElementById('pricing')?.scrollIntoView({ behavior: 'smooth' });
              }}
              onRefresh={() => syncPortalState(session)}
            />

            <div className="platform-strip" aria-label="Supported client architectures">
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
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container">
          <p className="footer-wordmark" aria-hidden="true">
            NETMIRROR
          </p>
          <div className="footer-grid">
            <span>NETMIRROR DISTRIBUTION PORTAL · MACOS, WINDOWS, ANDROID</span>
            <nav className="footer-links" aria-label="Footer">
              <a href="#captures" className="footer-link">CAPTURES</a>
              <a href="#pricing" className="footer-link">PRICING</a>
              <a href="#security" className="footer-link">PRIVACY</a>
              <a href="#downloads" className="footer-link">PORTAL</a>
            </nav>
            <span className="mono">FIREBASE AUTH + LICENSED BINARY GATE</span>
          </div>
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

      <CaptureLightbox
        item={inspectedCapture}
        onClose={() => setInspectedCapture(null)}
      />
    </>
  );
}

export default App;
