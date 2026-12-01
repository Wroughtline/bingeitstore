import React, { useEffect, useRef } from 'react';

/**
 * Fixed full-viewport Observe background video playing at 0.5x speed,
 * unaffected by page scroll and free of overlays or filters.
 */
export const BackgroundVideo: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = 0.5;

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => {
      if (mq.matches) {
        video.pause();
      } else {
        video.play().catch(() => {});
      }
    };
    syncMotion();
    mq.addEventListener('change', syncMotion);
    return () => mq.removeEventListener('change', syncMotion);
  }, []);

  return (
    <video
      ref={videoRef}
      src="/videos/observe-hero.mp4"
      className="site-bg-video"
      muted
      autoPlay
      loop
      playsInline
      preload="auto"
      aria-hidden="true"
    />
  );
};
