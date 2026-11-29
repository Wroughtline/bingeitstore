import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

export interface CaptureItem {
  id: string;
  title: string;
  meta: string;
  src: string;
  alt: string;
  objectPosition?: string;
}

const CUBE_FACES: Array<CaptureItem & { faceClass: string }> = [
  {
    id: 'cube-home',
    faceClass: 'cube-face--front',
    title: 'HOME HUB',
    meta: 'GALAXY S25 · 1080×2340 · HOME FEED',
    src: '/screenshots/device-home.webp',
    alt: 'NetMirror Android debug screenshot showing the Home feed and OTT switcher bar',
    objectPosition: '50% 24%',
  },
  {
    id: 'cube-movies',
    faceClass: 'cube-face--bottom',
    title: 'CINEMA DECK',
    meta: 'GALAXY S25 · 1080×2340 · MOVIES VIEW',
    src: '/screenshots/device-movies.webp',
    alt: 'NetMirror Android debug screenshot showing the Movies tab and genre filters',
    objectPosition: '50% 26%',
  },
  {
    id: 'cube-catalog',
    faceClass: 'cube-face--back',
    title: 'TOP 10 ROWS',
    meta: 'GALAXY S25 · 1080×2340 · CURATED ROWS',
    src: '/screenshots/device-catalog.webp',
    alt: 'NetMirror Android debug screenshot showing Top 10 and series carousels',
    objectPosition: '50% 38%',
  },
  {
    id: 'cube-search',
    faceClass: 'cube-face--top',
    title: 'ALL-OTT FIND',
    meta: 'GALAXY S25 · 1080×2340 · UNIFIED SEARCH',
    src: '/screenshots/device-search.webp',
    alt: 'NetMirror Android debug screenshot showing All OTT in One Search overlay',
    objectPosition: '50% 10%',
  },
];

interface RolodexHeroProps {
  priceInr: number;
  hasActiveLicense: boolean;
  onPrimaryAction: () => void;
  onInspectCapture: (item: CaptureItem) => void;
}

export const RolodexHero: React.FC<RolodexHeroProps> = ({
  priceInr,
  hasActiveLicense,
  onPrimaryAction,
  onInspectCapture,
}) => {
  const heroRef = useRef<HTMLElement>(null);
  const bgTitleRef = useRef<HTMLHeadingElement>(null);
  const cubeRef = useRef<HTMLDivElement>(null);
  const spinTweenRef = useRef<gsap.core.Tween | null>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const ctx = gsap.context(() => {
      if (bgTitleRef.current && heroRef.current) {
        gsap.fromTo(
          bgTitleRef.current,
          { opacity: 0.92, y: 18 },
          {
            opacity: 0.92,
            y: 0,
            duration: 0.9,
            ease: 'power3.out',
          }
        );

        gsap.to(bgTitleRef.current, {
          opacity: 0.3,
          ease: 'none',
          scrollTrigger: {
            trigger: heroRef.current,
            start: 'top top',
            end: 'bottom top',
            scrub: true,
          },
        });
      }

      if (cubeRef.current) {
        if (prefersReduced) {
          gsap.set(cubeRef.current, { rotateX: 0 });
          setPaused(true);
        } else {
          spinTweenRef.current = gsap.to(cubeRef.current, {
            rotateX: 360,
            duration: 20,
            ease: 'none',
            repeat: -1,
          });
        }
      }
    }, heroRef);

    return () => {
      spinTweenRef.current?.kill();
      spinTweenRef.current = null;
      ctx.revert();
    };
  }, []);

  function toggleRotation() {
    const tween = spinTweenRef.current;
    if (!tween && cubeRef.current) {
      spinTweenRef.current = gsap.to(cubeRef.current, {
        rotateX: '+=360',
        duration: 20,
        ease: 'none',
        repeat: -1,
      });
      setPaused(false);
      return;
    }
    if (!tween) return;
    if (paused) {
      tween.resume();
      setPaused(false);
    } else {
      tween.pause();
      setPaused(true);
    }
  }

  return (
    <section ref={heroRef} className="hero-rolodex" aria-label="NetMirror 3D showcase">
      <div className="hero-bg-wordmark" aria-hidden="true">
        <h1 ref={bgTitleRef} className="hero-title">
          NETMIRROR
        </h1>
      </div>

      <div className="cube-stage">
        <div ref={cubeRef} className="cube-wrapper" role="group" aria-label="3D device preview prism">
          {CUBE_FACES.map((face) => (
            <button
              key={face.id}
              type="button"
              className={`cube-face ${face.faceClass}`}
              onClick={() => onInspectCapture(face)}
              aria-label={`Inspect ${face.title} debug screenshot`}
            >
              <img
                src={face.src}
                alt={face.alt}
                className="cube-face-img"
                style={{ objectPosition: face.objectPosition || 'center' }}
                decoding="async"
              />
              <span className="cube-face-scrim" aria-hidden="true" />
              <span className="cube-face-label">{face.title}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="hero-dock">
        <div className="hero-fact-group">
          <span className="hero-kicker">
            MACOS UNIVERSAL · WINDOWS X64/X86 · ANDROID APK · V3.6.0
          </span>
          <p className="hero-subline">
            Native ad-free streaming clients unified under one ₹{priceInr} annual Firebase license for up to 3 devices.
          </p>
        </div>

        <div className="hero-controls">
          <button
            type="button"
            className="motion-toggle-btn"
            onClick={toggleRotation}
            aria-pressed={paused}
          >
            {paused ? 'RESUME 3D' : 'PAUSE 3D'}
          </button>
          <a href="#captures" className="btn btn-glass">
            LIVE CAPTURES
          </a>
          <button
            type="button"
            className="btn btn-gradient"
            onClick={onPrimaryAction}
          >
            {hasActiveLicense ? 'OPEN DOWNLOADS' : `GET PASS — ₹${priceInr}/YR`}
          </button>
        </div>
      </div>
    </section>
  );
};
