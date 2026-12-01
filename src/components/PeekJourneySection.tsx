import React, { useState } from 'react';
import type { CaptureItem } from './CaptureShowcase';
import { ChevronLeftIcon, ChevronRightIcon, ExpandIcon } from './Icons';

export interface PeekJourneyItem extends CaptureItem {
  hub: string;
  label: string;
  caption: string;
}

export const PEEK_JOURNEY_ITEMS: PeekJourneyItem[] = [
  {
    id: 'netflix-home',
    hub: 'NETFLIX HUB',
    label: 'Netflix Hero',
    title: 'Featured Spotlight & Continue Watching',
    src: '/previews/01-netflix-home.jpg',
    alt: 'BingeIt Netflix hub showing featured movie hero banner, genre filters, and Continue Watching row',
    caption:
      'Open directly to featured releases with instant Play & Details buttons, 15 genre filter pills, and synced Resume Playback.',
  },
  {
    id: 'prime-showcase',
    hub: 'PRIME VIDEO',
    label: 'Prime Showcase',
    title: 'Widescreen Showcase & Synced Queue',
    src: '/previews/02-prime-showcase.jpg',
    alt: 'BingeIt Prime Video hub showing widescreen showcase banner, category tabs, and Continue Watching carousel',
    caption:
      'Switch seamlessly between Netflix, Prime Video, Disney+, and Hotstar from the unified top bar while keeping one Continue Watching shelf.',
  },
  {
    id: 'trending-discovery',
    hub: 'SMART DISCOVERY',
    label: 'Match & Top 10',
    title: 'Worldwide Trending & Taste Matches',
    src: '/previews/03-trending-discovery.jpg',
    alt: 'BingeIt discovery screen with Trending Worldwide percentages, taste-matched rows, and Top 10 movies',
    caption:
      'Browse Trending Worldwide match scores, personalized "Because you watched" rails, and live Top 10 charts across catalogs.',
  },
  {
    id: 'disney-vault',
    hub: 'DISNEY+ HUB',
    label: 'Disney+ Vault',
    title: 'Curated Vaults, Animation & Docs',
    src: '/previews/04-disney-vault.jpg',
    alt: 'BingeIt Disney+ hub displaying Out of the Vault, Princesses and Fairy Tales, and Disney Documentaries rows',
    caption:
      'Explore animated classics, family favorites, and documentary collections cleanly arranged without cluttered banners or ads.',
  },
  {
    id: 'hotstar-rows',
    hub: 'HOTSTAR HUB',
    label: 'Hotstar Genres',
    title: 'Genre Shelves & IMDb Runtime Strip',
    src: '/previews/05-hotstar-rows.jpg',
    alt: 'BingeIt Hotstar hub showing Comedy Movies, Horror stories, and Korean shelves with IMDb ratings and durations',
    caption:
      'Jump straight into Comedy, Horror, and regional shelves with runtime, release year, and IMDb rating badges right under every poster.',
  },
  {
    id: 'korean-library',
    hub: 'K-DRAMA GRID',
    label: 'Korean Series',
    title: 'Full Grid Library & Season Counts',
    src: '/previews/06-korean-library.jpg',
    alt: 'BingeIt Korean series full grid showing drama posters with release year and season counts',
    caption:
      'Open full-catalog grids to scan dozens of series at once with clean year and season badges and one-click episode launch.',
  },
  {
    id: 'anime-tv-rails',
    hub: 'TV & ANIME',
    label: 'Anime & TV',
    title: 'Anime, Binge-Worthy TV & Drama Rails',
    src: '/previews/07-anime-tv-rails.jpg',
    alt: 'BingeIt Prime hub displaying Anime, Binge-worthy TV, and Drama Series rows with IMDb badges',
    caption:
      'Move effortlessly between subbed and dubbed anime, acclaimed comedy/drama boxsets, and trending episodic series.',
  },
  {
    id: 'series-browser',
    hub: 'DEEP CATALOG',
    label: 'Series Wall',
    title: 'High-Density Global Series Browser',
    src: '/previews/08-series-browser.jpg',
    alt: 'BingeIt complete series catalog wall displaying global and Indian web series posters',
    caption:
      'Scan international hits, Indian originals, and binge-ready season libraries inside one responsive native window.',
  },
];

interface PeekJourneySectionProps {
  onOpenLightbox: (index: number) => void;
}

export const PeekJourneySection: React.FC<PeekJourneySectionProps> = ({ onOpenLightbox }) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const current = PEEK_JOURNEY_ITEMS[activeIndex] ?? PEEK_JOURNEY_ITEMS[0];
  const stepText = `${String(activeIndex + 1).padStart(2, '0')} / ${String(
    PEEK_JOURNEY_ITEMS.length
  ).padStart(2, '0')}`;

  function showPrev() {
    setActiveIndex((idx) => (idx - 1 + PEEK_JOURNEY_ITEMS.length) % PEEK_JOURNEY_ITEMS.length);
  }

  function showNext() {
    setActiveIndex((idx) => (idx + 1) % PEEK_JOURNEY_ITEMS.length);
  }

  return (
    <section id="peek" className="editorial-section peek-section">
      <div className="container">
        <div className="section-header-block peek-header">
          <div className="peek-header-copy">
            <span className="pill peek-eyebrow">IN-APP PREVIEW · 08 SCREENS</span>
            <h2 className="section-display peek-title">A PEEK IN TO BINGE JOURNEY</h2>
          </div>
          <p className="section-lead peek-lead">
            Unified Netflix, Prime Video, Disney+, and Hotstar hubs inside one native client—click any screen to inspect.
          </p>
        </div>

        <div className="peek-workspace">
          <div className="glass-card peek-stage">
            <div className="peek-stage-bar">
              <div className="peek-stage-meta">
                <span className="peek-hub-tag">{current.hub}</span>
                <span className="mono peek-step-counter">{stepText}</span>
              </div>

              <div className="peek-stage-controls">
                <button
                  type="button"
                  className="icon-btn peek-ctrl-btn"
                  aria-label="Previous app screen"
                  onClick={showPrev}
                >
                  <ChevronLeftIcon size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn peek-ctrl-btn"
                  aria-label="Next app screen"
                  onClick={showNext}
                >
                  <ChevronRightIcon size={15} />
                </button>
                <button
                  type="button"
                  className="btn btn-glass peek-expand-btn"
                  onClick={() => onOpenLightbox(activeIndex)}
                >
                  <ExpandIcon size={14} />
                  <span>EXPAND</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              className="peek-stage-media-btn"
              aria-label={`Inspect ${current.title} full screen`}
              onClick={() => onOpenLightbox(activeIndex)}
            >
              <img
                src={current.src}
                alt={current.alt}
                className="peek-stage-img"
                loading="eager"
              />
            </button>

            <div className="peek-stage-caption">
              <div>
                <h3 className="peek-stage-title">{current.title}</h3>
                <p className="peek-stage-desc">{current.caption}</p>
              </div>
              <span className="peek-zoom-hint">CLICK TO EXPAND</span>
            </div>
          </div>

          <div className="peek-thumb-grid" role="list" aria-label="App screen previews">
            {PEEK_JOURNEY_ITEMS.map((item, idx) => {
              const isActive = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="listitem"
                  aria-pressed={isActive}
                  className={`peek-thumb ${isActive ? 'is-active' : ''}`}
                  onClick={() => setActiveIndex(idx)}
                >
                  <div className="peek-thumb-media">
                    <img
                      src={item.src}
                      alt={item.label}
                      className="peek-thumb-img"
                      loading="lazy"
                    />
                  </div>
                  <div className="peek-thumb-foot">
                    <span className="mono peek-thumb-num">{String(idx + 1).padStart(2, '0')}</span>
                    <span className="peek-thumb-label">{item.label}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
