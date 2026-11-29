import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

export interface CaptureItem {
  id: string;
  title: string;
  src: string;
  alt: string;
  objectPosition?: string;
}

const CUBE_FACES: Array<CaptureItem & { faceClass: string }> = [
  {
    id: 'cube-home',
    faceClass: 'cube-face--front',
    title: 'HOME',
    src: '/screenshots/device-home.webp',
    alt: 'NetMirror Home interface',
    objectPosition: '50% 24%',
  },
  {
    id: 'cube-movies',
    faceClass: 'cube-face--bottom',
    title: 'MOVIES',
    src: '/screenshots/device-movies.webp',
    alt: 'NetMirror Movies view',
    objectPosition: '50% 26%',
  },
  {
    id: 'cube-catalog',
    faceClass: 'cube-face--back',
    title: 'TOP 10',
    src: '/screenshots/device-catalog.webp',
    alt: 'NetMirror Top 10 catalog view',
    objectPosition: '50% 38%',
  },
  {
    id: 'cube-search',
    faceClass: 'cube-face--top',
    title: 'SEARCH',
    src: '/screenshots/device-search.webp',
    alt: 'NetMirror Search view',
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

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const ctx = gsap.context(() => {
      if (bgTitleRef.current && heroRef.current) {
        gsap.fromTo(
          bgTitleRef.current,
          { opacity: 0.94, y: 16 },
          {
            opacity: 0.94,
            y: 0,
            duration: 0.85,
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
        } else {
          gsap.to(cubeRef.current, {
            rotateX: 360,
            duration: 20,
            ease: 'none',
            repeat: -1,
          });
        }
      }
    }, heroRef);

    return () => ctx.revert();
  }, []);

  return (
    <section ref={heroRef} className="hero-rolodex" aria-label="NetMirror">
      <div className="hero-bg-wordmark" aria-hidden="true">
        <h1 ref={bgTitleRef} className="hero-title">
          NETMIRROR
        </h1>
      </div>

      <div className="cube-stage">
        <div ref={cubeRef} className="cube-wrapper" role="group" aria-label="NetMirror previews">
          {CUBE_FACES.map((face) => (
            <button
              key={face.id}
              type="button"
              className={`cube-face ${face.faceClass}`}
              onClick={() => onInspectCapture(face)}
              aria-label={`View ${face.title}`}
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
        <p className="hero-tagline">
          AD-FREE NATIVE STREAMING FOR MACOS, WINDOWS &amp; ANDROID
        </p>

        <div className="hero-controls">
          <a href="#showcase" className="btn btn-glass">
            EXPLORE
          </a>
          <button
            type="button"
            className="btn btn-gradient"
            onClick={onPrimaryAction}
          >
            {hasActiveLicense ? 'DOWNLOADS' : `GET PASS — ₹${priceInr}/YR`}
          </button>
        </div>
      </div>
    </section>
  );
};
