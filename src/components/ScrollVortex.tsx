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
];

interface CardMeta {
  angle: number;
  speed: number;
  phase: number;
}

const CARD_META: CardMeta[] = VORTEX_POSTERS.map((_, index) => ({
  angle: (index / VORTEX_POSTERS.length) * Math.PI * 2 + 0.18,
  speed: 0.78 + ((index * 5) % VORTEX_POSTERS.length) * 0.055,
  phase: ((index * 7) % VORTEX_POSTERS.length) / VORTEX_POSTERS.length,
}));

function computeBellOpacity(progress: number): number {
  if (progress < 0.18) {
    return progress / 0.18;
  }
  if (progress <= 0.74) return 1;
  return Math.max(0, (1 - progress) / 0.26);
}

/**
 * Fixed 3D Golden Scroll Vortex background showcasing original theatrical movie posters
 * orbiting outward around the viewport edges as the user scrolls.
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

    let rafId = 0;

    const renderFrame = () => {
      rafId = 0;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const centerX = vw / 2;
      const centerY = vh / 2;
      const isCompact = vw < 768;

      const minRx = Math.max(96, centerX * (isCompact ? 0.36 : 0.24));
      const maxRx = centerX * (isCompact ? 0.96 : 0.94);
      const minRy = Math.max(88, centerY * (isCompact ? 0.32 : 0.22));
      const maxRy = centerY * (isCompact ? 0.9 : 0.88);
      const peakOpacity = isCompact ? 0.54 : 0.84;

      CARD_META.forEach((meta, index) => {
        const el = cardRefs.current[index];
        if (!el) return;

        const cardW = el.offsetWidth || 168;
        const cardH = el.offsetHeight || 252;
        const progress = (meta.phase + scrollY * 0.00052 * meta.speed) % 1;
        const currentAngle = meta.angle + scrollY * 0.0028 * meta.speed;

        const rx = minRx + (maxRx - minRx) * progress;
        const ry = minRy + (maxRy - minRy) * progress;

        const x = centerX + Math.cos(currentAngle) * rx - cardW / 2;
        const y = centerY + Math.sin(currentAngle) * ry - cardH / 2;
        const scale = 0.6 + progress * 0.56;
        const z = -180 + progress * 340;
        const rotZ = Math.sin(currentAngle) * 14 + progress * 18 * (index % 2 === 0 ? 1 : -1);
        const opacity = computeBellOpacity(progress) * peakOpacity;

        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) scale(${scale.toFixed(3)}) rotateZ(${rotZ.toFixed(2)}deg)`;
        el.style.opacity = opacity.toFixed(3);
      });
    };

    const scheduleFrame = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();
    window.addEventListener('scroll', scheduleFrame, { passive: true });
    window.addEventListener('resize', scheduleFrame, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleFrame);
      window.removeEventListener('resize', scheduleFrame);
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
