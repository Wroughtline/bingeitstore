import React, { useEffect, useRef } from 'react';

const PEEK_INITIAL_DELAY_MS = 450;
const PEEK_INTERVAL_MS = 3000;
const PEEK_DURATION_MS = 950;
const PEEK_AMPLITUDE = 0.16;
const CURTAIN_PAST_THRESHOLD = 0.75;

function computeJumpEnvelope(t: number): number {
  if (t <= 0 || t >= 1) return 0;
  if (t < 0.34) {
    const u = t / 0.34;
    return 1 - Math.pow(1 - u, 3);
  }
  if (t <= 0.45) {
    return 1;
  }
  const u = (t - 0.45) / 0.55;
  return Math.pow(Math.cos((u * Math.PI) / 2), 1.6);
}

/**
 * Scroll-driven split-curtain portal entrance ("binge" / "IT") that opens
 * on scroll to reveal the live cosmos portal background and swirling posters,
 * with a gentle landing peek jump repeating every 3s until scrolled past.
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

    let disposed = false;
    let rafId = 0;
    let jumpRafId = 0;
    let nextJumpTimer: number | undefined;
    let nudgeProgress = 0;
    let lastScrollY = window.scrollY || window.pageYOffset || 0;

    const getPortalDistance = () => {
      const trackH = trackRef.current?.offsetHeight || 0;
      const stageH = stageRef.current?.offsetHeight || 0;
      const stickyTravel = trackH > stageH ? trackH - stageH : 0;
      const vh = window.visualViewport?.height || window.innerHeight || 1;
      return stickyTravel > 0 ? Math.max(stickyTravel * 0.92, 1) : vh * 1.15;
    };

    const getScrollProgress = () => {
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const distance = getPortalDistance();
      return Math.min(Math.max(scrollY / distance, 0), 1);
    };

    const applyProgress = (scrollProgress: number, visualProgress = scrollProgress) => {
      const curtainsCleared = scrollProgress >= 0.96;
      if (stageRef.current) {
        stageRef.current.style.zIndex = curtainsCleared ? '10' : '80';
      }
      if (panelLeftRef.current) {
        panelLeftRef.current.style.transform = `translate3d(${(-105 * visualProgress).toFixed(2)}%, 0, 0)`;
        panelLeftRef.current.style.pointerEvents = curtainsCleared ? 'none' : 'auto';
      }
      if (panelRightRef.current) {
        panelRightRef.current.style.transform = `translate3d(${(105 * visualProgress).toFixed(2)}%, 0, 0)`;
        panelRightRef.current.style.pointerEvents = curtainsCleared ? 'none' : 'auto';
      }

      if (wordmarkRef.current) {
        const scale = 1 + 0.35 * visualProgress;
        const wordOpacity =
          visualProgress <= 0.62 ? 1 : Math.max(0, 1 - (visualProgress - 0.62) / 0.32);
        wordmarkRef.current.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
        wordmarkRef.current.style.opacity = wordOpacity.toFixed(3);
      }

      const splitX = 42 * visualProgress;
      if (bingeRef.current) {
        bingeRef.current.style.transform = `translate3d(${(-splitX).toFixed(2)}%, 0, 0)`;
      }
      if (itRef.current) {
        itRef.current.style.transform = `translate3d(${splitX.toFixed(2)}%, 0, 0)`;
      }

      if (cueRef.current) {
        const cueOpacity = Math.max(0, 1 - scrollProgress / 0.22);
        cueRef.current.style.opacity = cueOpacity.toFixed(3);
        cueRef.current.style.pointerEvents = cueOpacity > 0.05 ? 'auto' : 'none';
      }
    };

    const updateFrame = () => {
      rafId = 0;
      if (prefersReduced) {
        applyProgress(1, 1);
        return;
      }
      const scrollProgress = getScrollProgress();
      const effectiveNudge =
        scrollProgress >= CURTAIN_PAST_THRESHOLD ? 0 : nudgeProgress * (1 - scrollProgress);
      const visualProgress = Math.min(1, scrollProgress + effectiveNudge);
      applyProgress(scrollProgress, visualProgress);
    };

    const scheduleFrame = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateFrame);
      }
    };

    const clearScheduledJump = () => {
      if (nextJumpTimer !== undefined) {
        window.clearTimeout(nextJumpTimer);
        nextJumpTimer = undefined;
      }
    };

    const stopJump = () => {
      if (jumpRafId) {
        window.cancelAnimationFrame(jumpRafId);
        jumpRafId = 0;
      }
      if (nudgeProgress !== 0) {
        nudgeProgress = 0;
        scheduleFrame();
      }
    };

    const scheduleJump = (delayMs: number) => {
      clearScheduledJump();
      if (disposed || prefersReduced || document.visibilityState === 'hidden') return;
      if (getScrollProgress() >= CURTAIN_PAST_THRESHOLD) return;
      nextJumpTimer = window.setTimeout(() => {
        nextJumpTimer = undefined;
        runCurtainJump();
      }, delayMs);
    };

    function runCurtainJump() {
      if (disposed || prefersReduced || document.visibilityState === 'hidden') return;
      if (getScrollProgress() >= CURTAIN_PAST_THRESHOLD) return;
      if (jumpRafId) window.cancelAnimationFrame(jumpRafId);

      const startTime = performance.now();
      const step = (now: number) => {
        if (disposed) return;
        const scrollProgress = getScrollProgress();
        if (scrollProgress >= CURTAIN_PAST_THRESHOLD) {
          jumpRafId = 0;
          nudgeProgress = 0;
          scheduleFrame();
          return;
        }
        const elapsed = now - startTime;
        const t = Math.min(elapsed / PEEK_DURATION_MS, 1);
        nudgeProgress = PEEK_AMPLITUDE * computeJumpEnvelope(t);
        applyProgress(
          scrollProgress,
          Math.min(1, scrollProgress + nudgeProgress * (1 - scrollProgress))
        );
        if (t < 1) {
          jumpRafId = window.requestAnimationFrame(step);
        } else {
          jumpRafId = 0;
          nudgeProgress = 0;
          scheduleJump(PEEK_INTERVAL_MS);
        }
      };

      jumpRafId = window.requestAnimationFrame(step);
    }

    const onScroll = () => {
      const currentY = window.scrollY || window.pageYOffset || 0;
      const moved = Math.abs(currentY - lastScrollY) > 4;
      lastScrollY = currentY;
      scheduleFrame();
      if (!moved && currentY <= 4) return;
      stopJump();
      scheduleJump(PEEK_INTERVAL_MS);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stopJump();
        clearScheduledJump();
      } else {
        scheduleJump(PEEK_INTERVAL_MS);
      }
    };

    updateFrame();
    scheduleJump(PEEK_INITIAL_DELAY_MS);

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', scheduleFrame, { passive: true });
    window.visualViewport?.addEventListener('resize', scheduleFrame, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (jumpRafId) window.cancelAnimationFrame(jumpRafId);
      clearScheduledJump();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', scheduleFrame);
      window.visualViewport?.removeEventListener('resize', scheduleFrame);
      document.removeEventListener('visibilitychange', onVisibilityChange);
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
