import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

const BLINK_DURATION_MS = 5150;
const INTERSECTION_FALLBACK_MS = 950;

/**
 * Triggers a temporary highlight blink when a target reached via the guided
 * sign-in -> claim -> download flow enters the viewport.
 */
export function usePathHighlight<T extends HTMLElement>(
  targetRef: RefObject<T | null>,
  triggerKey: number,
  enabled = true
) {
  const [blinking, setBlinking] = useState(false);
  const handledKeyRef = useRef(0);

  const stopBlinking = useCallback(() => {
    setBlinking(false);
  }, []);

  useEffect(() => {
    if (!triggerKey) {
      handledKeyRef.current = 0;
      setBlinking(false);
      return;
    }
    if (!enabled || triggerKey === handledKeyRef.current) return;
    const node = targetRef.current;
    if (!node) return;

    let cancelled = false;
    let observer: IntersectionObserver | null = null;
    let fallbackTimer: number | undefined;

    const activate = () => {
      if (cancelled || handledKeyRef.current === triggerKey) return;
      handledKeyRef.current = triggerKey;
      observer?.disconnect();
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
      setBlinking(true);
    };

    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            activate();
          }
        },
        { threshold: 0.2 }
      );
      observer.observe(node);
      fallbackTimer = window.setTimeout(activate, INTERSECTION_FALLBACK_MS);
    } else {
      activate();
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
    };
  }, [targetRef, triggerKey, enabled]);

  useEffect(() => {
    if (!blinking) return;
    const timer = window.setTimeout(() => setBlinking(false), BLINK_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [blinking]);

  return { blinking, stopBlinking };
}
