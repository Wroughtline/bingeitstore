import { useCallback, useEffect, useState } from 'react';
import { AuthActionPage } from './components/AuthActionPage';
import { AuthModal } from './components/AuthModal';
import { NativeAuthPage } from './components/NativeAuthPage';
import { BackgroundVideo } from './components/BackgroundVideo';
import { CaptureShowcase } from './components/CaptureShowcase';
import { CheckoutModal } from './components/CheckoutModal';
import { DownloadsPanel } from './components/DownloadsPanel';
import { BrandMark, PlatformIcon } from './components/Icons';
import {
  LEGAL_ROUTES,
  LegalPageView,
  normalizeAppRoute,
  type LegalRoute,
} from './components/LegalPages';
import { PassGeneratorPage } from './components/PassGeneratorPage';
import { PricingSection } from './components/PricingSection';
import { RolodexHero } from './components/RolodexHero';
import { ScrollVortex } from './components/ScrollVortex';
import { signOutAccount, subscribeAuth, type AuthSession } from './lib/firebase';
import {
  fetchDownloads,
  fetchHealth,
  fetchLicenseStatus,
  redeemPassCode,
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

type UtilityRoute = '/pass-gen' | '/admin' | '/auth-action' | '/native-auth';
type AppRoute = LegalRoute | UtilityRoute;

function resolveAppRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (
    clean === '/pass-gen' ||
    clean === '/admin' ||
    clean === '/auth-action' ||
    clean === '/native-auth'
  ) {
    return clean;
  }
  return normalizeAppRoute(clean);
}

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
  const [pendingRedeemCode, setPendingRedeemCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('redeem')?.trim().toUpperCase() || '';
  });

  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? resolveAppRoute(window.location.pathname) : '/'
  );
  const supportEmail = (import.meta.env.VITE_SUPPORT_EMAIL || 'mohanrajauria@gmail.com').trim();

  const navigateTo = useCallback((target: string) => {
    const [rawPath, rawHash] = target.split('#');
    const nextRoute = resolveAppRoute(rawPath || '/');
    const nextUrl = rawHash ? `${nextRoute}#${rawHash}` : nextRoute;
    if (window.location.pathname + window.location.hash !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    setRoute(nextRoute);
    if (nextRoute === '/') {
      if (rawHash) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            document.getElementById(rawHash)?.scrollIntoView({ behavior: 'smooth' });
          });
        });
      } else {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(resolveAppRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const isAdminRoute = route === '/pass-gen' || route === '/admin';
    const isNoIndexRoute = isAdminRoute || route === '/auth-action' || route === '/native-auth';
    if (route === '/') {
      document.title = 'BingeIt — Native Streaming Client';
    } else if (isAdminRoute) {
      document.title = 'Pass Generator — BingeIt';
    } else if (route === '/auth-action') {
      document.title = 'Account Security Action — BingeIt';
    } else if (route === '/native-auth') {
      document.title = 'Connect BingeIt App — BingeIt';
    } else {
      const match = LEGAL_ROUTES.find((item) => item.path === route);
      document.title = match ? match.title : 'BingeIt';
    }

    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (isNoIndexRoute) {
      if (!robotsMeta) {
        robotsMeta = document.createElement('meta');
        robotsMeta.name = 'robots';
        document.head.appendChild(robotsMeta);
      }
      robotsMeta.content = 'noindex, nofollow';
    } else if (robotsMeta) {
      robotsMeta.remove();
    }
  }, [route]);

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
    if (!pendingRedeemCode || route === '/pass-gen' || route === '/admin' || route === '/auth-action' || route === '/native-auth') return;
    if (!session) {
      setAuthInitialMode('signin');
      setAuthModalOpen(true);
      return;
    }
    const code = pendingRedeemCode;
    setPendingRedeemCode('');
    redeemPassCode(session, code)
      .then((res) => {
        setLicense(res.license);
        window.history.replaceState({}, '', `${window.location.pathname}#downloads`);
        syncPortalState(session);
        requestAnimationFrame(() => {
          document.getElementById('downloads')?.scrollIntoView({ behavior: 'smooth' });
        });
      })
      .catch((err) => {
        setPortalError(err instanceof Error ? err.message : 'Could not redeem pass key.');
        window.history.replaceState({}, '', window.location.pathname);
      });
  }, [pendingRedeemCode, session, route, syncPortalState]);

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

      {route === '/' && (
        <>
          <BackgroundVideo />
          <ScrollVortex />
        </>
      )}

      <header className="site-header">
        <div className="nav-inner">
          <a
            href="/"
            className="brand"
            onClick={(e) => {
              e.preventDefault();
              navigateTo('/');
            }}
          >
            <BrandMark />
            <span>BINGEIT</span>
            <span className="live-dot" title="Online" aria-hidden="true" />
          </a>

          <nav className="nav-links" aria-label="Primary">
            <a
              href="/#showcase"
              className="nav-link"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/#showcase');
              }}
            >
              SHOWCASE
            </a>
            <a
              href="/#pricing"
              className="nav-link"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/#pricing');
              }}
            >
              PRICING
            </a>
            <a
              href="/#downloads"
              className="nav-link"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/#downloads');
              }}
            >
              DOWNLOADS
            </a>
            <a
              href="/contact"
              className="nav-link"
              aria-current={route === '/contact' ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/contact');
              }}
            >
              CONTACT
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
        {route === '/' ? (
          <>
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

            <CaptureShowcase />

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
                  onRedeemCode={async (code) => {
                    if (!session) return;
                    const res = await redeemPassCode(session, code);
                    setLicense(res.license);
                    await syncPortalState(session);
                  }}
                />
              </div>
            </section>
          </>
        ) : route === '/pass-gen' || route === '/admin' ? (
          <PassGeneratorPage
            session={session}
            onBackHome={() => navigateTo('/')}
            onSelfPassGranted={() => syncPortalState(session)}
          />
        ) : route === '/auth-action' ? (
          <AuthActionPage
            onBackHome={() => navigateTo('/')}
            onOpenSignIn={() => {
              navigateTo('/');
              setAuthInitialMode('signin');
              setAuthModalOpen(true);
            }}
          />
        ) : route === '/native-auth' ? (
          <NativeAuthPage
            session={session}
            onBackHome={() => navigateTo('/')}
          />
        ) : (
          <LegalPageView route={route} onNavigate={navigateTo} />
        )}
      </main>

      <footer className="site-footer">
        <div className="container">
          <p className="footer-wordmark" aria-hidden="true">
            BINGEIT
          </p>
          <div className="footer-grid">
            <span>BINGEIT · MACOS · WINDOWS · ANDROID</span>
            <nav className="footer-links" aria-label="Footer">
              <a
                href="/#showcase"
                className="footer-link"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('/#showcase');
                }}
              >
                SHOWCASE
              </a>
              <a
                href="/#pricing"
                className="footer-link"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('/#pricing');
                }}
              >
                PRICING
              </a>
              <a
                href="/#downloads"
                className="footer-link"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('/#downloads');
                }}
              >
                DOWNLOADS
              </a>
            </nav>
            <span className="mono">
              {health?.latestVersion
                ? (health.latestVersion.toUpperCase().startsWith('V')
                    ? health.latestVersion.toUpperCase()
                    : `V${health.latestVersion.toUpperCase()}`)
                : 'LATEST'}
            </span>
          </div>

          <div className="footer-compliance">
            <nav className="footer-compliance-links" aria-label="Legal & Support">
              {LEGAL_ROUTES.map((item) => (
                <a
                  key={item.path}
                  href={item.path}
                  className={`footer-link ${route === item.path ? 'footer-link--active' : ''}`}
                  aria-current={route === item.path ? 'page' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    navigateTo(item.path);
                  }}
                >
                  {item.label}
                </a>
              ))}
            </nav>
            <p className="footer-merchant-note">
              ₹69 INR / YEAR · DIGITAL SOFTWARE LICENSE ·{' '}
              <a href={`mailto:${supportEmail}`} className="footer-link">
                {supportEmail.toUpperCase()}
              </a>
            </p>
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
        onNavigatePolicy={navigateTo}
      />
    </>
  );
}

export default App;
