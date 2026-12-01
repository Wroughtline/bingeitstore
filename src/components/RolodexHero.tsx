import React, { useEffect, useRef } from 'react';

interface RolodexHeroProps {
  offerDays?: number;
  offerActive?: boolean;
  hasActiveLicense: boolean;
  onPrimaryAction: () => void;
}

/**
 * Scroll-driven split-curtain portal entrance ("binge" / "IT") that opens
 * on scroll to reveal the portal background, emerging posters, and Hero dock.
 */
export const RolodexHero: React.FC<RolodexHeroProps> = ({
  offerDays = 15,
  offerActive = true,
  hasActiveLicense,
  onPrimaryAction,
}) => {
  const trackRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const panelLeftRef = useRef<HTMLDivElement>(null);
  const panelRightRef = useRef<HTMLDivElement>(null);
  const wordmarkRef = useRef<HTMLDivElement>(null);
  const bingeRef = useRef<HTMLImageElement>(null);
  const itRef = useRef<HTMLImageElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const cueRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;

    const applyProgress = (progress: number) => {
      const curtainsCleared = progress >= 0.96;
      if (stageRef.current) {
        stageRef.current.style.zIndex = curtainsCleared ? '10' : '80';
      }
      if (panelLeftRef.current) {
        panelLeftRef.current.style.transform = `translate3d(${(-105 * progress).toFixed(2)}%, 0, 0)`;
        panelLeftRef.current.style.pointerEvents = curtainsCleared ? 'none' : 'auto';
      }
      if (panelRightRef.current) {
        panelRightRef.current.style.transform = `translate3d(${(105 * progress).toFixed(2)}%, 0, 0)`;
        panelRightRef.current.style.pointerEvents = curtainsCleared ? 'none' : 'auto';
      }

      if (wordmarkRef.current) {
        const scale = 1 + 0.35 * progress;
        const wordOpacity = progress <= 0.62 ? 1 : Math.max(0, 1 - (progress - 0.62) / 0.32);
        wordmarkRef.current.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
        wordmarkRef.current.style.opacity = wordOpacity.toFixed(3);
      }

      const splitX = 42 * progress;
      if (bingeRef.current) {
        bingeRef.current.style.transform = `translate3d(${(-splitX).toFixed(2)}%, 0, 0)`;
      }
      if (itRef.current) {
        itRef.current.style.transform = `translate3d(${splitX.toFixed(2)}%, 0, 0)`;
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
    const targetY = Math.ceil((window.innerHeight || 800) * 1.15);
    window.scrollTo({ top: targetY, behavior: 'smooth' });
  }

  return (
    <section ref={trackRef} className="portal-track" aria-label="BingeIt entrance">
      <h1 className="sr-only">bingeIT — Cinematic Cross-Platform Streaming Client</h1>

      <div ref={stageRef} className="portal-stage">
        <div ref={panelLeftRef} className="portal-panel portal-panel--left" aria-hidden="true" />
        <div ref={panelRightRef} className="portal-panel portal-panel--right" aria-hidden="true" />

        <div ref={wordmarkRef} className="portal-wordmark" aria-hidden="true">
          <img
            ref={bingeRef}
            src="/brand/binge-left.png"
            alt=""
            className="portal-logo-part portal-logo-part--left"
            decoding="async"
          />
          <img
            ref={itRef}
            src="/brand/it-right.png"
            alt=""
            className="portal-logo-part portal-logo-part--right"
            decoding="async"
          />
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
              className="btn btn-bronze"
              onClick={onPrimaryAction}
            >
              {hasActiveLicense
                ? 'OPEN DASHBOARD'
                : offerActive
                  ? `FREE ${offerDays}-DAY PASS (DEC 1–15)`
                  : 'SIGN IN TO BINGEIT'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
