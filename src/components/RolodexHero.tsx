import React, { useEffect, useRef } from 'react';

interface RolodexHeroProps {
  priceInr: number;
  hasActiveLicense: boolean;
  onPrimaryAction: () => void;
}

/**
 * Scroll-driven split-curtain portal entrance ("binge" / "IT") that opens
 * on scroll to reveal the Golden Scroll Vortex and Hero action dock.
 */
export const RolodexHero: React.FC<RolodexHeroProps> = ({
  priceInr,
  hasActiveLicense,
  onPrimaryAction,
}) => {
  const trackRef = useRef<HTMLElement>(null);
  const panelLeftRef = useRef<HTMLDivElement>(null);
  const panelRightRef = useRef<HTMLDivElement>(null);
  const wordmarkRef = useRef<HTMLDivElement>(null);
  const bingeRef = useRef<HTMLSpanElement>(null);
  const itRef = useRef<HTMLSpanElement>(null);
  const duotoneRef = useRef<HTMLDivElement>(null);
  const dotAmberRef = useRef<HTMLDivElement>(null);
  const dotTealRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const cueRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;

    const applyProgress = (progress: number) => {
      if (panelLeftRef.current) {
        panelLeftRef.current.style.transform = `translate3d(${(-105 * progress).toFixed(2)}%, 0, 0)`;
      }
      if (panelRightRef.current) {
        panelRightRef.current.style.transform = `translate3d(${(105 * progress).toFixed(2)}%, 0, 0)`;
      }

      if (wordmarkRef.current) {
        const scale = 1 + 0.35 * progress;
        const tracking = -0.03 - 0.05 * progress;
        const wordOpacity = progress <= 0.62 ? 1 : Math.max(0, 1 - (progress - 0.62) / 0.32);
        wordmarkRef.current.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
        wordmarkRef.current.style.letterSpacing = `${tracking.toFixed(4)}em`;
        wordmarkRef.current.style.opacity = wordOpacity.toFixed(3);
      }

      const splitX = 40 * progress;
      if (bingeRef.current) {
        bingeRef.current.style.transform = `translate3d(${(-splitX).toFixed(2)}%, 0, 0)`;
      }
      if (itRef.current) {
        itRef.current.style.transform = `translate3d(${splitX.toFixed(2)}%, 0, 0)`;
      }

      if (duotoneRef.current) {
        duotoneRef.current.style.opacity = (progress * 0.24).toFixed(3);
      }

      const dotFade = progress <= 0.72 ? 1 : Math.max(0, 1 - (progress - 0.72) / 0.28);
      if (dotAmberRef.current) {
        dotAmberRef.current.style.transform = `translate(calc(-50% + ${(40 * progress).toFixed(2)}vw), calc(-50% - ${(40 * progress).toFixed(2)}vh))`;
        dotAmberRef.current.style.opacity = dotFade.toFixed(3);
      }
      if (dotTealRef.current) {
        dotTealRef.current.style.transform = `translate(calc(-50% - ${(40 * progress).toFixed(2)}vw), calc(-50% + ${(40 * progress).toFixed(2)}vh))`;
        dotTealRef.current.style.opacity = dotFade.toFixed(3);
      }

      if (dockRef.current) {
        const dockOpacity = Math.min(1, Math.max(0, (progress - 0.22) / 0.45));
        dockRef.current.style.opacity = dockOpacity.toFixed(3);
        dockRef.current.style.pointerEvents = dockOpacity > 0.2 ? 'auto' : 'none';
      }

      if (cueRef.current) {
        const cueOpacity = Math.max(0, 1 - progress / 0.22);
        cueRef.current.style.opacity = cueOpacity.toFixed(3);
        cueRef.current.style.pointerEvents = cueOpacity > 0.05 ? 'auto' : 'none';
      }
    };

    const updateFrame = () => {
      rafId = 0;
      if (prefersReduced) {
        applyProgress(1);
        return;
      }
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const vh = window.innerHeight || 1;
      const progress = Math.min(Math.max(scrollY / (vh * 1.15), 0), 1);
      applyProgress(progress);
    };

    const scheduleFrame = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateFrame);
      }
    };

    updateFrame();
    window.addEventListener('scroll', scheduleFrame, { passive: true });
    window.addEventListener('resize', scheduleFrame, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleFrame);
      window.removeEventListener('resize', scheduleFrame);
    };
  }, []);

  function openPortal() {
    const targetY = Math.round((window.innerHeight || 800) * 1.15);
    window.scrollTo({ top: targetY, behavior: 'smooth' });
  }

  return (
    <section ref={trackRef} className="portal-track" aria-label="BingeIt entrance">
      <h1 className="sr-only">bingeIT — Cinematic Cross-Platform Streaming Client</h1>

      <div className="portal-stage">
        <div ref={duotoneRef} className="portal-duotone" aria-hidden="true" />
        <div className="portal-veil" aria-hidden="true" />

        <div ref={dotAmberRef} className="portal-dot portal-dot--amber" aria-hidden="true" />
        <div ref={dotTealRef} className="portal-dot portal-dot--teal" aria-hidden="true" />

        <div ref={panelLeftRef} className="portal-panel portal-panel--left" aria-hidden="true" />
        <div ref={panelRightRef} className="portal-panel portal-panel--right" aria-hidden="true" />

        <div ref={wordmarkRef} className="portal-wordmark" aria-hidden="true">
          <span ref={bingeRef} className="portal-word-part">
            binge
          </span>
          <span ref={itRef} className="portal-word-part">
            IT
          </span>
        </div>

        <button
          ref={cueRef}
          type="button"
          className="portal-cue"
          onClick={openPortal}
          aria-label="Scroll to enter BingeIt"
        >
          <span>SCROLL TO ENTER</span>
          <span className="portal-cue-arrow" aria-hidden="true">↓</span>
        </button>

        <div ref={dockRef} className="hero-dock">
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
      </div>
    </section>
  );
};
