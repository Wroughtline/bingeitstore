import React from 'react';
import { BingeWord } from './BingeWord';

const HIGHLIGHTS = [
  {
    tag: 'ALL MAJOR PLATFORMS',
    value: 'Netflix, Prime, Disney+ & JioHotstar',
  },
  {
    tag: 'EXTREMELY CHEAP PRICE',
    value: 'Stream everything at a fraction of standard plans',
  },
  {
    tag: 'LAUNCH SPECIAL',
    value: 'First 15 days completely free',
  },
];

export const FussSection: React.FC = () => {
  return (
    <section id="fuss" className="editorial-section fuss-section">
      <div className="container">
        <div className="section-header-block fuss-header">
          <h2 className="section-display fuss-title">WHAT&apos;S ALL THIS FUSS ?</h2>
        </div>

        <div className="fuss-card">
          <p className="fuss-summary">
            <BingeWord>bingeIT</BingeWord> is an all-in-one movie &amp; series streaming app offered at an extremely cheap
            price—bringing top streaming platforms like Netflix, Prime Video, Disney+, and
            JioHotstar together in one clean place, with your first 15 days completely free as a
            Launch Special.
          </p>

          <div className="fuss-pills-row">
            {HIGHLIGHTS.map((item) => (
              <div key={item.tag} className="fuss-stat">
                <span className="fuss-stat-tag">{item.tag}</span>
                <span className="fuss-stat-value">{item.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
