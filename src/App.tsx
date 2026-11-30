import { useCallback, useEffect, useState } from 'react';
import { AuthModal } from './components/AuthModal';
import { CaptureLightbox } from './components/CaptureLightbox';
import { CaptureShowcase, type CaptureItem } from './components/CaptureShowcase';
import { CheckoutModal } from './components/CheckoutModal';
import { DownloadsPanel } from './components/DownloadsPanel';
import { BrandMark, PlatformIcon } from './components/Icons';
import { PricingSection } from './components/PricingSection';
import { RolodexHero } from './components/RolodexHero';
import { ScrollVortex } from './components/ScrollVortex';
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
      '365 days across up to 3 devices',
      'Ad-free playback & offline downloads',
      'Instant Razorpay UPI, cards & netbanking activation',
    ],
  },
];

const PLATFORM_TARGETS = [
  { name: 'macOS', label: 'MACOS' },
  { name: 'Windows', label: 'WINDOWS' },
  { name: 'Android', label: 'ANDROID' },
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

      <ScrollVortex />

      <header className="site-header">
        <div className="nav-inner">
          <a href="#" className="brand">
            <BrandMark />
            <span>BINGEIT</span>
            <span className="live-dot" title="Online" aria-hidden="true" />
          </a>

          <nav className="nav-links" aria-label="Primary">
            <a href="#showcase" className="nav-link">
              SHOWCASE
            </a>
            <a href="#pricing" className="nav-link">
              PRICING
            </a>
            <a href="#downloads" className="nav-link">
              DOWNLOADS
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

        <section id="downloads" className="portal-section">
          <div className="container">
            <div className="portal-header-row">
              <h2 className="portal-heading">DOWNLOADS</h2>
              <div className="platform-pills" aria-label="Platforms">
                {PLATFORM_TARGETS.map((item) => (
                  <span className="pill" key={item.name}>
                    <PlatformIcon platform={item.name} />
                    <span>{item.label}</span>
                  </span>
                ))}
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
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container">
          <p className="footer-wordmark" aria-hidden="true">
            BINGEIT
          </p>
          <div className="footer-grid">
            <span>BINGEIT · MACOS · WINDOWS · ANDROID</span>
            <nav className="footer-links" aria-label="Footer">
              <a href="#showcase" className="footer-link">SHOWCASE</a>
              <a href="#pricing" className="footer-link">PRICING</a>
              <a href="#downloads" className="footer-link">DOWNLOADS</a>
            </nav>
            <span className="mono">
              {health?.latestVersion
                ? (health.latestVersion.toUpperCase().startsWith('V')
                    ? health.latestVersion.toUpperCase()
                    : `V${health.latestVersion.toUpperCase()}`)
                : 'LATEST'}
            </span>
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
