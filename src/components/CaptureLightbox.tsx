import React, { useEffect, useRef } from 'react';
import type { CaptureItem } from './CaptureShowcase';
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from './Icons';

interface CaptureLightboxProps {
  item: CaptureItem | null;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  counterLabel?: string;
}

export const CaptureLightbox: React.FC<CaptureLightboxProps> = ({
  item,
  onClose,
  onPrev,
  onNext,
  counterLabel,
}) => {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!item) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && onPrev) onPrev();
      if (e.key === 'ArrowRight' && onNext) onNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose, onPrev, onNext]);

  if (!item) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="capture-lightbox-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel modal-panel--lightbox">
        <div className="modal-head" style={{ marginBottom: 0 }}>
          <div>
            {(item.hub || counterLabel) && (
              <span className="lightbox-meta">
                {[counterLabel, item.hub].filter(Boolean).join(' · ')}
              </span>
            )}
            <h2 id="capture-lightbox-title" className="modal-title">
              {item.title}
            </h2>
          </div>

          <div className="lightbox-actions">
            {onPrev && (
              <button
                type="button"
                className="icon-btn"
                aria-label="Previous preview"
                onClick={onPrev}
              >
                <ChevronLeftIcon />
              </button>
            )}
            {onNext && (
              <button
                type="button"
                className="icon-btn"
                aria-label="Next preview"
                onClick={onNext}
              >
                <ChevronRightIcon />
              </button>
            )}
            <button
              ref={closeRef}
              type="button"
              className="icon-btn"
              aria-label="Close preview"
              onClick={onClose}
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        <img
          src={item.src}
          alt={item.alt}
          className="lightbox-img"
        />

        {item.caption && <p className="lightbox-caption">{item.caption}</p>}
      </div>
    </div>
  );
};
