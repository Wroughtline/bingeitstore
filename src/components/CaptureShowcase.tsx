import React from 'react';

export interface CaptureItem {
  id: string;
  title: string;
  src: string;
  alt: string;
  objectPosition?: string;
}

export const CaptureShowcase: React.FC = () => {
  return (
    <section id="showcase" className="editorial-section">
      <div className="container">
        <div className="section-header-block">
          <h2 className="section-display">THE CLIENT</h2>
          <p className="section-lead">
            One unified streaming experience across desktop and mobile.
          </p>
        </div>

        <div className="showcase-blank" aria-hidden="true" />
      </div>
    </section>
  );
};
