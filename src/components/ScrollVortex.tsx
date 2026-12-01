import React, { useEffect, useRef } from 'react';

interface VortexPoster {
  id: string;
  title: string;
  src: string;
}

const VORTEX_POSTERS: VortexPoster[] = [
  { id: 'interstellar', title: 'Interstellar', src: '/posters/interstellar.jpg' },
  { id: 'the-dark-knight', title: 'The Dark Knight', src: '/posters/the-dark-knight.jpg' },
  { id: 'dune-part-two', title: 'Dune: Part Two', src: '/posters/dune-part-two.jpeg' },
  { id: 'oppenheimer', title: 'Oppenheimer', src: '/posters/oppenheimer.jpg' },
  { id: 'inception', title: 'Inception', src: '/posters/inception.jpg' },
  { id: 'blade-runner-2049', title: 'Blade Runner 2049', src: '/posters/blade-runner-2049.png' },
  { id: 'parasite', title: 'Parasite', src: '/posters/parasite.png' },
  { id: 'pulp-fiction', title: 'Pulp Fiction', src: '/posters/pulp-fiction.jpg' },
  { id: 'the-godfather', title: 'The Godfather', src: '/posters/the-godfather.jpg' },
  { id: 'mad-max-fury-road', title: 'Mad Max: Fury Road', src: '/posters/mad-max-fury-road.jpg' },
  { id: 'the-matrix', title: 'The Matrix', src: '/posters/the-matrix.png' },
  { id: 'spider-verse', title: 'Spider-Man: Across the Spider-Verse', src: '/posters/spider-verse.jpg' },
  { id: 'shawshank-redemption', title: 'The Shawshank Redemption', src: '/posters/shawshank-redemption.jpg' },
  { id: 'fight-club', title: 'Fight Club', src: '/posters/fight-club.jpg' },
  { id: 'whiplash', title: 'Whiplash', src: '/posters/whiplash.jpg' },
  { id: 'spirited-away', title: 'Spirited Away', src: '/posters/spirited-away.png' },
  { id: 'top-gun-maverick', title: 'Top Gun: Maverick', src: '/posters/top-gun-maverick.jpg' },
  { id: 'everything-everywhere', title: 'Everything Everywhere All at Once', src: '/posters/everything-everywhere.jpg' },
];

const VIDEO_W = 832;
const VIDEO_H = 464;
// Normalized center of the swirling portal inside observe-hero.mp4
const PORTAL_U = 0.51;
const PORTAL_V = 0.355;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const CYCLE_SECONDS = 18;

interface CardMeta {
  angle: number;
  phase: number;
}

const CARD_META: CardMeta[] = VORTEX_POSTERS.map((_, index) => ({
  angle: index * GOLDEN_ANGLE,
  phase: index / VORTEX_POSTERS.length,
}));

/** Maps the video's object-cover + object-bottom portal center to viewport pixels. */
function getPortalCenter(vw: number, vh: number): { x: number; y: number } {
  const scale = Math.max(vw / VIDEO_W, vh / VIDEO_H);
  const renderW = VIDEO_W * scale;
  const renderH = VIDEO_H * scale;
  const offsetX = (vw - renderW) / 2;
  const offsetY = vh - renderH;
  return {
    x: offsetX + PORTAL_U * renderW,
    y: offsetY + PORTAL_V * renderH,
  };
}

function computePortalOpacity(progress: number): number {
  if (progress < 0.05) return 0;
  if (progress < 0.22) return (progress - 0.05) / 0.17;
  if (progress <= 0.78) return 1;
  return Math.max(0, (1 - progress) / 0.22);
}

/**
 * Fixed 3D Golden Vortex whose 18 original theatrical movie posters continuously
 * emerge from the background portal's center and spiral outward on their own.
 */
export const ScrollVortex: React.FC = () => {
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      for (const el of cardRefs.current) {
        if (el) el.style.opacity = '0';
      }
      return;
    }

    let vw = window.innerWidth;
    let vh = window.innerHeight;
    let portal = getPortalCenter(vw, vh);
    let isCompact = vw < 768;
    let maxRx = Math.max(vw - portal.x, portal.x) * (isCompact ? 0.96 : 0.92);
    let maxRy = Math.max(vh - portal.y, portal.y) * (isCompact ? 0.92 : 0.9);
    let peakOpacity = isCompact ? 0.62 : 0.88;
    let cardW = cardRefs.current[0]?.offsetWidth || 168;
    let cardH = cardRefs.current[0]?.offsetHeight || 252;

    const handleResize = () => {
      vw = window.innerWidth;
      vh = window.innerHeight;
      portal = getPortalCenter(vw, vh);
      isCompact = vw < 768;
      maxRx = Math.max(vw - portal.x, portal.x) * (isCompact ? 0.96 : 0.92);
      maxRy = Math.max(vh - portal.y, portal.y) * (isCompact ? 0.92 : 0.9);
      peakOpacity = isCompact ? 0.62 : 0.88;
      cardW = cardRefs.current[0]?.offsetWidth || 168;
      cardH = cardRefs.current[0]?.offsetHeight || 252;
    };

    let rafId = 0;
    let lastTime = performance.now();
    let elapsedSec = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      elapsedSec += dt;

      const cyclePos = elapsedSec / CYCLE_SECONDS;

      CARD_META.forEach((meta, index) => {
        const el = cardRefs.current[index];
        if (!el) return;

        const progress = (meta.phase + cyclePos) % 1;
        const spiralEase = Math.pow(progress, 1.24);
        const currentAngle = meta.angle + progress * 1.15 + elapsedSec * 0.08;

        const rx = maxRx * spiralEase;
        const ry = maxRy * spiralEase;

        const x = portal.x + Math.cos(currentAngle) * rx - cardW / 2;
        const y = portal.y + Math.sin(currentAngle) * ry - cardH / 2;
        const scale = 0.08 + spiralEase * 1.18;
        const z = -420 + spiralEase * 720;
        const rotZ = Math.sin(currentAngle) * 14 + spiralEase * 22 * (index % 2 === 0 ? 1 : -1);
        const opacity = computePortalOpacity(progress) * peakOpacity;

        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) scale(${scale.toFixed(3)}) rotateZ(${rotZ.toFixed(2)}deg)`;
        el.style.opacity = opacity.toFixed(3);
      });

      rafId = window.requestAnimationFrame(tick);
    };

    window.addEventListener('resize', handleResize, { passive: true });
    window.visualViewport?.addEventListener('resize', handleResize, { passive: true });
    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <div className="vortex-container" aria-hidden="true">
      {VORTEX_POSTERS.map((poster, index) => (
        <div
          key={poster.id}
          ref={(node) => {
            cardRefs.current[index] = node;
          }}
          className="vortex-card"
        >
          <img
            src={poster.src}
            alt=""
            loading="eager"
            decoding="async"
          />
        </div>
      ))}
    </div>
  );
};
