import React, { useEffect, useRef } from 'react';
import type { CaptureItem } from './RolodexHero';
import { CloseIcon } from './Icons';

interface CaptureLightboxProps {
  item: CaptureItem | null;
  onClose: () => void;
}

export const CaptureLightbox: React.FC<CaptureLightboxProps> = ({ item, onClose }) => {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!item) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose]);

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
            <h2 id="capture-lightbox-title" className="modal-title">
              {item.title}
            </h2>
            <div className="capture-spec" style={{ marginTop: 4 }}>
              {item.meta}
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="icon-btn"
            aria-label="Close capture preview"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>

        <img
          src={item.src}
          alt={item.alt}
          className="lightbox-img"
        />
      </div>
    </div>
  );
};
