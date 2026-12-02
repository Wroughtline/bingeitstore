import React, { useEffect, useState } from 'react';
import { BingeWord } from './BingeWord';
import type { CaptureItem } from './CaptureShowcase';

export interface PeekJourneyItem extends CaptureItem {
  hub: string;
  label: string;
  caption: string;
}

export const PEEK_JOURNEY_ITEMS: PeekJourneyItem[] = [
  {
    id: 'netflix-home',
    hub: 'NETFLIX HUB',
    label: 'Featured Hero & Resume',
    title: 'Featured Spotlight & Continue Watching',
    src: '/previews/01-netflix-home.jpg',
    alt: 'BingeIt Netflix hub showing featured movie hero banner, genre filters, and Continue Watching row',
    caption:
      'Open directly to featured releases with instant Play & Details buttons, 15 genre filter pills, and synced Resume Playback.',
  },
  {
    id: 'prime-showcase',
    hub: 'PRIME VIDEO',
    label: 'Widescreen Showcase',
    title: 'Widescreen Showcase & Synced Queue',
    src: '/previews/02-prime-showcase.jpg',
    alt: 'BingeIt Prime Video hub showing widescreen showcase banner, category tabs, and Continue Watching carousel',
    caption:
      'Switch seamlessly between Netflix, Prime Video, Disney+, and Hotstar from the unified top bar while keeping one Continue Watching shelf.',
  },
  {
    id: 'trending-discovery',
    hub: 'SMART DISCOVERY',
    label: 'Trending & Top 10',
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
    label: 'Genre Shelves & Ratings',
    title: 'Genre Shelves & IMDb Runtime Strip',
    src: '/previews/05-hotstar-rows.jpg',
    alt: 'BingeIt Hotstar hub showing Comedy Movies, Horror stories, and Korean shelves with IMDb ratings and durations',
    caption:
      'Jump straight into Comedy, Horror, and regional shelves with runtime, release year, and IMDb rating badges right under every poster.',
  },
  {
    id: 'korean-library',
    hub: 'K-DRAMA GRID',
    label: 'Korean Series Grid',
    title: 'Full Grid Library & Season Counts',
    src: '/previews/06-korean-library.jpg',
    alt: 'BingeIt Korean series full grid showing drama posters with release year and season counts',
    caption:
      'Open full-catalog grids to scan dozens of series at once with clean year and season badges and one-click episode launch.',
  },
  {
    id: 'anime-tv-rails',
    hub: 'TV & ANIME',
    label: 'Anime & Binge TV',
    title: 'Anime, Binge-Worthy TV & Drama Rails',
    src: '/previews/07-anime-tv-rails.jpg',
    alt: 'BingeIt Prime hub displaying Anime, Binge-worthy TV, and Drama Series rows with IMDb badges',
    caption:
      'Move effortlessly between subbed and dubbed anime, acclaimed comedy/drama boxsets, and trending episodic series.',
  },
  {
    id: 'series-browser',
    hub: 'DEEP CATALOG',
    label: 'Global Series Wall',
    title: 'High-Density Global Series Browser',
    src: '/previews/08-series-browser.jpg',
    alt: 'BingeIt complete series catalog wall displaying global and Indian web series posters',
    caption:
      'Scan international hits, Indian originals, and binge-ready season libraries inside one responsive native window.',
  },
];

export const PeekJourneySection: React.FC = () => {
  const [poppedIndex, setPoppedIndex] = useState<number | null>(null);

  useEffect(() => {
    if (poppedIndex === null) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPoppedIndex(null);
    };

    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest('.peek-card')) return;
      setPoppedIndex(null);
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [poppedIndex]);

  return (
    <section id="peek" className="editorial-section peek-section">
      <div className="container">
        <div className="section-header-block peek-header">
          <h2 className="section-display peek-title">
            A PEAK IN TO YOUR <BingeWord>BINGE</BingeWord> JOURNEY
          </h2>
        </div>

        <div
          className={`peek-gallery-grid ${poppedIndex !== null ? 'has-popped' : ''}`}
          role="list"
          aria-label="App screen previews"
        >
          {PEEK_JOURNEY_ITEMS.map((item, idx) => {
            const isPopped = poppedIndex === idx;
            return (
              <button
                key={item.id}
                type="button"
                role="listitem"
                aria-pressed={isPopped}
                className={`peek-card ${isPopped ? 'is-popped' : ''}`}
                aria-label={isPopped ? `Restore ${item.title}` : `Pop out ${item.title}`}
                onClick={() => setPoppedIndex((curr) => (curr === idx ? null : idx))}
              >
                <div className="peek-card-media">
                  <img
                    src={item.src}
                    alt={item.alt}
                    className="peek-card-img"
                    loading={idx < 4 ? 'eager' : 'lazy'}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
