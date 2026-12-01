import React, { useEffect, useRef } from 'react';

/**
 * Scroll-driven split-curtain portal entrance ("binge" / "IT") that opens
 * on scroll to reveal the live cosmos portal background and swirling posters.
 */
export const RolodexHero: React.FC = () => {
  const trackRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const panelLeftRef = useRef<HTMLDivElement>(null);
  const panelRightRef = useRef<HTMLDivElement>(null);
  const wordmarkRef = useRef<HTMLDivElement>(null);
  const bingeRef = useRef<HTMLImageElement>(null);
  const itRef = useRef<HTMLImageElement>(null);
  const cueRef = useRef<HTMLDivElement>(null);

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

      if (cueRef.current) {
        const cueOpacity = Math.max(0, 1 - progress / 0.22);
        cueRef.current.style.opacity = cueOpacity.toFixed(3);
        cueRef.current.style.pointerEvents = cueOpacity > 0.05 ? 'auto' : 'none';
      }
    };

    const getPortalDistance = () => {
      const trackH = trackRef.current?.offsetHeight || 0;
      const stageH = stageRef.current?.offsetHeight || 0;
      const stickyTravel = trackH > stageH ? trackH - stageH : 0;
      const vh = window.visualViewport?.height || window.innerHeight || 1;
      return stickyTravel > 0 ? Math.max(stickyTravel * 0.92, 1) : vh * 1.15;
    };

    const updateFrame = () => {
      rafId = 0;
      if (prefersReduced) {
        applyProgress(1);
        return;
      }
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const distance = getPortalDistance();
      const progress = Math.min(Math.max(scrollY / distance, 0), 1);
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
    window.visualViewport?.addEventListener('resize', scheduleFrame, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleFrame);
      window.removeEventListener('resize', scheduleFrame);
      window.visualViewport?.removeEventListener('resize', scheduleFrame);
    };
  }, []);

  function openPortal() {
    const trackH = trackRef.current?.offsetHeight || 0;
    const stageH = stageRef.current?.offsetHeight || 0;
    const stickyTravel = trackH > stageH ? trackH - stageH : 0;
    const vh = window.visualViewport?.height || window.innerHeight || 800;
    const targetY = Math.ceil(stickyTravel > 0 ? stickyTravel * 0.94 : vh * 1.15);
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

        <div ref={cueRef} className="portal-cue-group">
          <span className="portal-cue-hint">Scroll down or tap to open</span>
          <button
            type="button"
            className="portal-cue"
            onClick={openPortal}
            aria-label="Scroll to enter BingeIt"
          >
            <span>SCROLL TO ENTER</span>
            <span className="portal-cue-arrow" aria-hidden="true">↓</span>
          </button>
        </div>
      </div>
    </section>
  );
};
