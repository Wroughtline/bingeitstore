import React from 'react';

export interface CaptureItem {
  id: string;
  title: string;
  src: string;
  alt: string;
  objectPosition?: string;
  hub?: string;
  label?: string;
  caption?: string;
}

export const CaptureShowcase: React.FC = () => {
  return (
    <section id="showcase" className="editorial-section">
      <div className="container">
        <div className="section-header-block">
          <h2 className="section-display">HOW TO BINGE ?</h2>
        </div>

        <div className="showcase-blank" aria-hidden="true" />
      </div>
    </section>
  );
};
