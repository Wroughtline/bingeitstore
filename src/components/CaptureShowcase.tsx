import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { CaptureItem } from './RolodexHero';
import { ExpandIcon } from './Icons';

gsap.registerPlugin(ScrollTrigger);

const FEATURED_CAPTURE: CaptureItem = {
  id: 'featured-landscape',
  title: 'WIDESCREEN STREAM ENGINE',
  meta: 'DEBUG DEVICE · SM_S931W LANDSCAPE · 2340×1080 · APP.NETMIRROR.NMV2',
  src: '/screenshots/device-landscape-home.webp',
  alt: 'Landscape widescreen capture of NetMirror running live on Android debug hardware',
  objectPosition: '50% 50%',
};

const SUB_CAPTURES: CaptureItem[] = [
  {
    id: 'sub-movies',
    title: 'MOVIES & OTT LAUNCHER',
    meta: 'ANDROID PORTRAIT · 1080×2340',
    src: '/screenshots/device-movies.webp',
    alt: 'NetMirror Movies view captured from debug Android device showing Crime Patrol hero and OTT app dock',
    objectPosition: '50% 28%',
  },
  {
    id: 'sub-catalog',
    title: 'CURATED TOP 10 ROWS',
    meta: 'ANDROID PORTRAIT · 1080×2340',
    src: '/screenshots/device-catalog.webp',
    alt: 'NetMirror scrolled catalog view showing Top 10 Netflix and series rows',
    objectPosition: '50% 36%',
  },
  {
    id: 'sub-search',
    title: 'ALL-OTT UNIFIED SEARCH',
    meta: 'ANDROID PORTRAIT · 1080×2340',
    src: '/screenshots/device-search.webp',
    alt: 'NetMirror Search dialog with All OTT in One Search toggle captured from Android device',
    objectPosition: '50% 10%',
  },
  {
    id: 'sub-downloads',
    title: 'NATIVE DOWNLOADS SHEET',
    meta: 'ANDROID PORTRAIT · 1080×2340',
    src: '/screenshots/device-downloads.webp',
    alt: 'NetMirror native in-app Downloads manager overlay captured from Android device',
    objectPosition: '50% 62%',
  },
];

interface CaptureShowcaseProps {
  onInspectCapture: (item: CaptureItem) => void;
}

export const CaptureShowcase: React.FC<CaptureShowcaseProps> = ({ onInspectCapture }) => {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      gsap.from('[data-capture-reveal]', {
        y: 28,
        opacity: 0,
        duration: 0.75,
        ease: 'power3.out',
        stagger: 0.08,
        scrollTrigger: {
          trigger: sectionRef.current,
          start: 'top 78%',
          once: true,
        },
      });
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  return (
    <section ref={sectionRef} id="captures" className="editorial-section">
      <div className="container">
        <div className="section-header-block">
          <h2 className="section-display">LIVE CAPTURES</h2>
          <div className="section-deck">
            <p className="section-lead">
              Unretouched frames captured directly from live NetMirror debug hardware. Hover any viewport to transition from monochrome cinema grade to full color, or select to inspect full resolution.
            </p>
            <span className="pill">VERIFIED USB ADB · SM_S931W</span>
          </div>
        </div>

        <div className="captures-stack">
          <button
            type="button"
            className="capture-card"
            data-capture-reveal
            onClick={() => onInspectCapture(FEATURED_CAPTURE)}
            aria-label={`Inspect ${FEATURED_CAPTURE.title}`}
          >
            <div className="window-chrome">
              <div className="traffic-lights" aria-hidden="true">
                <span className="traffic-dot traffic-dot--red" />
                <span className="traffic-dot traffic-dot--yellow" />
                <span className="traffic-dot traffic-dot--green" />
              </div>
              <span className="window-meta">NETMIRROR CLIENT // WIDESCREEN VIEWPORT</span>
              <ExpandIcon />
            </div>
            <div className="capture-frame-video">
              <img
                src={FEATURED_CAPTURE.src}
                alt={FEATURED_CAPTURE.alt}
                className="capture-media capture-media--contain"
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="capture-footer">
              <h3 className="capture-title">{FEATURED_CAPTURE.title}</h3>
              <span className="capture-spec">{FEATURED_CAPTURE.meta}</span>
            </div>
          </button>

          <div className="sub-captures-grid">
            {SUB_CAPTURES.map((item) => (
              <button
                key={item.id}
                type="button"
                className="capture-card"
                data-capture-reveal
                onClick={() => onInspectCapture(item)}
                aria-label={`Inspect ${item.title}`}
              >
                <div className="capture-frame-43">
                  <img
                    src={item.src}
                    alt={item.alt}
                    className="capture-media"
                    style={{ objectPosition: item.objectPosition }}
                    loading="lazy"
                    decoding="async"
                  />
                </div>
                <div className="capture-footer">
                  <div>
                    <h3 className="capture-title">{item.title}</h3>
                    <span className="capture-spec">{item.meta}</span>
                  </div>
                  <ExpandIcon />
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="device-status-bar">
          <span>
            <strong style={{ color: '#FFFFFF', fontWeight: 700, letterSpacing: '0.12em' }}>
              CROSS-PLATFORM TARGETS:
            </strong>{' '}
            macOS Universal (.dmg / .zip), Windows Static EXE (x64 / x86), and Android APK (minSdk 24 · targetSdk 35).
          </span>
          <span className="mono">APP.NETMIRROR.NMV2 · V3.6.0</span>
        </div>
      </div>
    </section>
  );
};
