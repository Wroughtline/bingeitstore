import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthActionPage } from './components/AuthActionPage';
import { AuthModal } from './components/AuthModal';
import { BackgroundVideo } from './components/BackgroundVideo';
import { CaptureLightbox } from './components/CaptureLightbox';
import { CaptureShowcase } from './components/CaptureShowcase';
import { CheckoutModal } from './components/CheckoutModal';
import { DownloadsPanel } from './components/DownloadsPanel';
import { BrandMark, CloseIcon, DashboardIcon, MenuIcon, PlatformIcon } from './components/Icons';
import {
  LEGAL_ROUTES,
  LegalPageView,
  normalizeAppRoute,
  type LegalRoute,
} from './components/LegalPages';
import { NativeAuthPage } from './components/NativeAuthPage';
import { OfferClaimModal } from './components/OfferClaimModal';
import { PassGeneratorPage } from './components/PassGeneratorPage';
import { PEEK_JOURNEY_ITEMS, PeekJourneySection } from './components/PeekJourneySection';
import { PricingSection } from './components/PricingSection';
import { RolodexHero } from './components/RolodexHero';
import { ScrollVortex } from './components/ScrollVortex';
import { DashboardPage } from './components/dashboard/DashboardPage';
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
  type LicenseSummary,
  type Plan,
} from './lib/storeApi';

const DEFAULT_PLANS: Plan[] = [
  {
    id: 'personal',
    name: '15-Day Launch Pass',
    priceUsd: 0,
    priceInr: 0,
    durationDays: 15,
    billingCycle: '15 Days',
    maxDevices: 3,
    summary: 'Free 15-day launch access (Dec 1 – Dec 15, 2026) across macOS, Windows, and Android.',
    features: [
      'macOS Universal, Windows x64/x86 & Android APK',
      '15 days free across up to 3 devices (Dec 1–15, 2026)',
      'Track subscription & invite bonuses in Dashboard',
    ],
  },
];

const PLATFORM_TARGETS = [
  { name: 'macOS', label: 'MACOS' },
  { name: 'Windows', label: 'WINDOWS' },
  { name: 'Android', label: 'ANDROID' },
];

const REF_STORAGE_KEY = 'bingeit_pending_ref_v1';

type UtilityRoute = '/dashboard' | '/pass-gen' | '/admin' | '/auth-action' | '/native-auth';
type AppRoute = LegalRoute | UtilityRoute;

function resolveAppRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (
    clean === '/dashboard' ||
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
  const [licenseSummary, setLicenseSummary] = useState<LicenseSummary | null>(null);
  const [artifacts, setArtifacts] = useState<DownloadArtifact[]>([]);
  const [loadingPortal, setLoadingPortal] = useState(false);
  const [portalError, setPortalError] = useState('');

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'signin' | 'signup'>('signin');
  const [offerModalOpen, setOfferModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingOfferAfterAuth, setPendingOfferAfterAuth] = useState(false);
  const [checkoutPlan, setCheckoutPlan] = useState<Plan | null>(null);
  const [pendingCheckoutPlan, setPendingCheckoutPlan] = useState<Plan | null>(null);
  const [peekLightboxIndex, setPeekLightboxIndex] = useState<number | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  const [pendingRedeemCode, setPendingRedeemCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('redeem')?.trim().toUpperCase() || '';
  });

  const [pendingReferralCode, setPendingReferralCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const fromUrl = new URLSearchParams(window.location.search).get('ref')?.trim().toUpperCase() || '';
    if (fromUrl) {
      try {
        localStorage.setItem(REF_STORAGE_KEY, fromUrl);
      } catch {
        // ignore storage limits
      }
      return fromUrl;
    }
    try {
      return localStorage.getItem(REF_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const clearPendingReferral = useCallback(() => {
    setPendingReferralCode('');
    try {
      localStorage.removeItem(REF_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? resolveAppRoute(window.location.pathname) : '/'
  );
  const supportEmail = (import.meta.env.VITE_SUPPORT_EMAIL || 'mohanrajauria@gmail.com').trim();

  const navigateTo = useCallback((target: string) => {
    setMobileMenuOpen(false);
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
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  useEffect(() => {
    const headerEl = headerRef.current;
    if (!headerEl) return;

    const resetHeader = (animated = false) => {
      headerEl.style.transition = animated
        ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'none';
      headerEl.style.transform = '';
      headerEl.style.pointerEvents = '';
    };

    if (route !== '/' || mobileMenuOpen) {
      resetHeader(false);
      return;
    }

    let rafId = 0;
    let lastScrollY = Math.max(window.scrollY || window.pageYOffset || 0, 0);
    let currentOffset = 0;
    let upAccum = 0;
    let isRevealedByUpScroll = false;
    let initialized = false;

    const getClampedScrollY = () => {
      const raw = window.scrollY || window.pageYOffset || 0;
      const maxScroll = Math.max(
        document.documentElement.scrollHeight - window.innerHeight,
        0
      );
      return Math.min(Math.max(raw, 0), maxScroll);
    };

    const syncHeaderPosition = () => {
      rafId = 0;
      const stageEl = document.querySelector<HTMLElement>('.portal-stage');
      const scrollY = getClampedScrollY();

      if (!stageEl) {
        currentOffset = 0;
        upAccum = 0;
        isRevealedByUpScroll = false;
        lastScrollY = scrollY;
        initialized = true;
        resetHeader(false);
        return;
      }

      const stageTop = stageEl.getBoundingClientRect().top;
      if (stageTop >= 0) {
        currentOffset = 0;
        upAccum = 0;
        isRevealedByUpScroll = false;
        lastScrollY = scrollY;
        initialized = true;
        resetHeader(false);
        return;
      }

      const delta = scrollY - lastScrollY;
      lastScrollY = scrollY;
      const hideDistance = headerEl.offsetHeight + 4;

      if (!initialized) {
        initialized = true;
        currentOffset = Math.max(stageTop, -hideDistance);
        headerEl.style.transition = 'none';
        headerEl.style.transform = `translate3d(0, ${currentOffset}px, 0)`;
        headerEl.style.pointerEvents = currentOffset <= -headerEl.offsetHeight ? 'none' : '';
        return;
      }

      if (delta < 0) {
        // Reveal the full banner immediately whenever the user scrolls up past the portal.
        upAccum += -delta;
        if (upAccum >= 2 && (!isRevealedByUpScroll || currentOffset !== 0)) {
          isRevealedByUpScroll = true;
          currentOffset = 0;
          resetHeader(true);
        }
        return;
      }

      if (delta > 0) {
        upAccum = 0;
        isRevealedByUpScroll = false;
        currentOffset = Math.max(currentOffset - delta, stageTop, -hideDistance);
        headerEl.style.transition = 'none';
        headerEl.style.transform = `translate3d(0, ${currentOffset}px, 0)`;
        headerEl.style.pointerEvents = currentOffset <= -headerEl.offsetHeight ? 'none' : '';
      }
    };

    const onScroll = () => {
      syncHeaderPosition();
      if (!rafId) {
        rafId = requestAnimationFrame(syncHeaderPosition);
      }
    };

    const onResize = () => {
      const stageEl = document.querySelector<HTMLElement>('.portal-stage');
      const scrollY = getClampedScrollY();
      lastScrollY = scrollY;
      if (!stageEl) {
        currentOffset = 0;
        isRevealedByUpScroll = false;
        resetHeader(false);
        return;
      }
      const stageTop = stageEl.getBoundingClientRect().top;
      if (stageTop >= 0 || isRevealedByUpScroll) {
        currentOffset = 0;
        resetHeader(false);
        return;
      }
      const hideDistance = headerEl.offsetHeight + 4;
      currentOffset = Math.max(currentOffset, stageTop, -hideDistance);
      headerEl.style.transition = 'none';
      headerEl.style.transform = `translate3d(0, ${currentOffset}px, 0)`;
      headerEl.style.pointerEvents = currentOffset <= -headerEl.offsetHeight ? 'none' : '';
    };

    syncHeaderPosition();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      if (rafId) cancelAnimationFrame(rafId);
      resetHeader(false);
    };
  }, [route, mobileMenuOpen]);

  useEffect(() => {
    const isAdminRoute = route === '/pass-gen' || route === '/admin';
    const isNoIndexRoute = isAdminRoute || route === '/auth-action' || route === '/native-auth' || route === '/dashboard';
    if (route === '/') {
      document.title = 'BingeIt — Free Dec 1–15 Launch Pass & Cross-Platform Client';
    } else if (route === '/dashboard') {
      document.title = 'Dashboard — BingeIt';
    } else if (isAdminRoute) {
      document.title = 'Admin Console — BingeIt';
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
      setLicenseSummary(null);
      setArtifacts([]);
      setPortalError('');
      return;
    }
    setLoadingPortal(true);
    setPortalError('');
    try {
      const licRes = await fetchLicenseStatus(activeSession);
      setLicense(licRes.license);
      setLicenseSummary(licRes.summary || null);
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
  const offer = health?.offer;
  const offerDays = offer?.durationDays ?? 15;
  const offerActive = offer ? offer.active : true;
  const hasActiveLicense = licenseSummary ? licenseSummary.active : license?.status === 'active';

  function openOfferFlow() {
    if (!session) {
      setPendingOfferAfterAuth(true);
      setAuthInitialMode('signup');
      setAuthModalOpen(true);
      return;
    }
    setOfferModalOpen(true);
  }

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

      <header ref={headerRef} className="site-header">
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
              href="/#peek"
              className="nav-link"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/#peek');
              }}
            >
              PREVIEW
            </a>
            <a
              href="/#showcase"
              className="nav-link"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/#showcase');
              }}
            >
              HOW TO BINGE ?
            </a>
            <a
              href="/#pricing"
              className="nav-link"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/#pricing');
              }}
            >
              LAUNCH OFFER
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
                <button
                  type="button"
                  className={`btn btn-nav-plain btn-nav-dash ${hasActiveLicense ? 'btn-nav-dash--active' : ''}`}
                  onClick={() => navigateTo('/dashboard')}
                >
                  <DashboardIcon size={14} />
                  <span>
                    DASHBOARD
                    {hasActiveLicense && licenseSummary ? ` · ${licenseSummary.daysRemaining}D` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-nav-plain btn-nav-signout"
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
                  className="btn btn-bronze btn-nav-cta"
                  onClick={openOfferFlow}
                >
                  {offerActive ? `FREE ${offerDays}D PASS` : 'SIGN IN'}
                </button>
              </>
            )}

            <button
              type="button"
              className="icon-btn mobile-menu-toggle"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-drawer"
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              {mobileMenuOpen ? <CloseIcon size={18} /> : <MenuIcon size={18} />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav id="mobile-nav-drawer" className="mobile-nav-drawer" aria-label="Mobile navigation">
            <a
              href="/#peek"
              className="mobile-nav-link"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/#peek');
              }}
            >
              A PEEK IN TO BINGE JOURNEY
            </a>
            <a
              href="/#showcase"
              className="mobile-nav-link"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/#showcase');
              }}
            >
              HOW TO BINGE ?
            </a>
            <a
              href="/#pricing"
              className="mobile-nav-link"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/#pricing');
              }}
            >
              LAUNCH OFFER
            </a>
            <a
              href="/#downloads"
              className="mobile-nav-link"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/#downloads');
              }}
            >
              DOWNLOADS
            </a>
            <a
              href="/dashboard"
              className="mobile-nav-link"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/dashboard');
              }}
            >
              DASHBOARD
            </a>
            <a
              href="/contact"
              className="mobile-nav-link"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('/contact');
              }}
            >
              CONTACT &amp; SUPPORT
            </a>
            <div className="mobile-nav-actions">
              {session ? (
                <button
                  type="button"
                  className="btn btn-nav-plain"
                  style={{ width: '100%' }}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    signOutAccount();
                  }}
                >
                  SIGN OUT ({session.email})
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-glass"
                    style={{ width: '100%' }}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setAuthInitialMode('signin');
                      setAuthModalOpen(true);
                    }}
                  >
                    SIGN IN / SIGN UP
                  </button>
                  <button
                    type="button"
                    className="btn btn-bronze"
                    style={{ width: '100%' }}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      openOfferFlow();
                    }}
                  >
                    {offerActive ? `CLAIM FREE ${offerDays}-DAY PASS` : 'GET ACCESS'}
                  </button>
                </>
              )}
            </div>
          </nav>
        )}
      </header>

      <main id="main-content">
        {route === '/' ? (
          <>
            <RolodexHero
              offerDays={offerDays}
              offerActive={offerActive}
              hasActiveLicense={hasActiveLicense}
              onPrimaryAction={() => {
                if (hasActiveLicense) {
                  navigateTo('/dashboard');
                } else {
                  openOfferFlow();
                }
              }}
            />

            <PeekJourneySection onOpenLightbox={setPeekLightboxIndex} />

            <CaptureShowcase />

            <PricingSection
              plan={activePlan}
              health={health}
              license={license}
              hasSession={Boolean(session)}
              onSignIn={() => {
                setAuthInitialMode('signin');
                setAuthModalOpen(true);
              }}
              onClaimOffer={openOfferFlow}
              onBuyPlan={openBuyFlow}
              onOpenDashboard={() => navigateTo('/dashboard')}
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
                  offerDays={offerDays}
                  offerActive={offerActive}
                  onRequestAuth={() => {
                    setAuthInitialMode('signin');
                    setAuthModalOpen(true);
                  }}
                  onClaimOffer={openOfferFlow}
                  onOpenDashboard={() => navigateTo('/dashboard')}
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
        ) : route === '/dashboard' ? (
          <DashboardPage
            session={session}
            pendingReferralCode={pendingReferralCode}
            onClearPendingReferral={clearPendingReferral}
            onRequestAuth={() => {
              setAuthInitialMode('signin');
              setAuthModalOpen(true);
            }}
            onBackHome={() => navigateTo('/')}
            onLicenseChanged={() => syncPortalState(session)}
          />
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
                href="/#peek"
                className="footer-link"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('/#peek');
                }}
              >
                APP PREVIEW
              </a>
              <a
                href="/#showcase"
                className="footer-link"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('/#showcase');
                }}
              >
                HOW TO BINGE ?
              </a>
              <a
                href="/#pricing"
                className="footer-link"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('/#pricing');
                }}
              >
                LAUNCH OFFER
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
              <a
                href="/dashboard"
                className="footer-link"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo('/dashboard');
                }}
              >
                DASHBOARD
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
              DEC 1–15 FREE 15-DAY LAUNCH OFFER · REFERRALS ACTIVE ·{' '}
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
        pendingReferralCode={pendingReferralCode}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingCheckoutPlan(null);
          setPendingOfferAfterAuth(false);
        }}
        onSuccess={() => {
          if (pendingOfferAfterAuth) {
            setPendingOfferAfterAuth(false);
            setOfferModalOpen(true);
            return;
          }
          if (pendingCheckoutPlan) {
            const p = pendingCheckoutPlan;
            setPendingCheckoutPlan(null);
            setCheckoutPlan(p);
          }
        }}
      />

      <OfferClaimModal
        open={offerModalOpen}
        session={session}
        health={health}
        initialReferralCode={pendingReferralCode}
        onClose={() => setOfferModalOpen(false)}
        onActivated={(activated) => {
          setLicense(activated);
          clearPendingReferral();
          syncPortalState(session);
        }}
        onOpenDashboard={() => navigateTo('/dashboard')}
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

      <CaptureLightbox
        item={peekLightboxIndex !== null ? PEEK_JOURNEY_ITEMS[peekLightboxIndex] ?? null : null}
        counterLabel={
          peekLightboxIndex !== null
            ? `${String(peekLightboxIndex + 1).padStart(2, '0')} / ${String(
                PEEK_JOURNEY_ITEMS.length
              ).padStart(2, '0')}`
            : undefined
        }
        onPrev={() =>
          setPeekLightboxIndex((idx) =>
            idx === null ? null : (idx - 1 + PEEK_JOURNEY_ITEMS.length) % PEEK_JOURNEY_ITEMS.length
          )
        }
        onNext={() =>
          setPeekLightboxIndex((idx) =>
            idx === null ? null : (idx + 1) % PEEK_JOURNEY_ITEMS.length
          )
        }
        onClose={() => setPeekLightboxIndex(null)}
      />
    </>
  );
}

export default App;
