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

const FEATURED_ITEM: CaptureItem = {
  id: 'featured-landscape',
  title: 'WIDESCREEN STREAM',
  src: '/screenshots/device-landscape-home.webp',
  alt: 'BingeIt widescreen interface',
  objectPosition: '50% 50%',
};

const SUB_ITEMS: CaptureItem[] = [
  {
    id: 'sub-movies',
    title: 'MOVIES',
    src: '/screenshots/device-movies.webp',
    alt: 'BingeIt Movies view',
    objectPosition: '50% 28%',
  },
  {
    id: 'sub-catalog',
    title: 'TOP 10',
    src: '/screenshots/device-catalog.webp',
    alt: 'BingeIt Top 10 rows',
    objectPosition: '50% 36%',
  },
  {
    id: 'sub-search',
    title: 'SEARCH',
    src: '/screenshots/device-search.webp',
    alt: 'BingeIt Search dialog',
    objectPosition: '50% 10%',
  },
  {
    id: 'sub-downloads',
    title: 'DOWNLOADS',
    src: '/screenshots/device-downloads.webp',
    alt: 'BingeIt Downloads manager',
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
        y: 20,
        opacity: 0,
        duration: 0.65,
        ease: 'power3.out',
        stagger: 0.06,
        scrollTrigger: {
          trigger: sectionRef.current,
          start: 'top 82%',
          once: true,
        },
      });
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  return (
    <section ref={sectionRef} id="showcase" className="editorial-section">
      <div className="container">
        <div className="section-header-block">
          <h2 className="section-display">THE CLIENT</h2>
          <p className="section-lead">
            One unified streaming experience across desktop and mobile.
          </p>
        </div>

        <div className="captures-bento">
          <button
            type="button"
            className="capture-card"
            data-capture-reveal
            onClick={() => onInspectCapture(FEATURED_ITEM)}
            aria-label={`View ${FEATURED_ITEM.title}`}
          >
            <div className="window-chrome">
              <div className="traffic-lights" aria-hidden="true">
                <span className="traffic-dot traffic-dot--red" />
                <span className="traffic-dot traffic-dot--yellow" />
                <span className="traffic-dot traffic-dot--green" />
              </div>
              <span className="window-meta">BINGEIT</span>
            </div>
            <div className="capture-frame-video">
              <img
                src={FEATURED_ITEM.src}
                alt={FEATURED_ITEM.alt}
                className="capture-media capture-media--contain"
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="capture-footer">
              <h3 className="capture-title">{FEATURED_ITEM.title}</h3>
            </div>
          </button>

          <div className="sub-captures-grid">
            {SUB_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="capture-card"
                data-capture-reveal
                onClick={() => onInspectCapture(item)}
                aria-label={`View ${item.title}`}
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
                  <h3 className="capture-title">{item.title}</h3>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
