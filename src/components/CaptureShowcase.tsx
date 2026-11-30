import React from 'react';
import { CheckIcon, PlatformIcon } from './Icons';

export interface CaptureItem {
  id: string;
  title: string;
  src: string;
  alt: string;
  objectPosition?: string;
}

interface PlatformCard {
  id: 'macos' | 'windows' | 'android';
  index: string;
  title: string;
  artifact: string;
  runtime: string;
  summary: string;
  highlights: string[];
}

const PLATFORMS: PlatformCard[] = [
  {
    id: 'macos',
    index: '01 / MACOS',
    title: 'Native Universal App',
    artifact: 'BingeIt-macOS.dmg',
    runtime: 'Apple Silicon + Intel · AppKit + WKWebView',
    summary:
      'Hardware-accelerated macOS client with clean borderless playback, native media keys, and zero third-party ad overlays.',
    highlights: ['Universal binary (.dmg)', 'Offline queue & instant resume'],
  },
  {
    id: 'windows',
    index: '02 / WINDOWS',
    title: 'Desktop Client',
    artifact: 'BingeIt-Windows-Setup.exe',
    runtime: 'Windows 10 / 11 · Win32 + WebView2',
    summary:
      'Lightweight native installer engineered for smooth 60fps library navigation, fast startup, and automated signed releases.',
    highlights: ['64-bit / 32-bit static installer', 'Built-in stream & MP4 downloader'],
  },
  {
    id: 'android',
    index: '03 / ANDROID',
    title: 'Mobile Client',
    artifact: 'BingeIt-Android.apk',
    runtime: 'Android 8.0+ · Picture-in-Picture',
    summary:
      'Dedicated Android APK with background Picture-in-Picture playback, adaptive quality switching, and single-account sync.',
    highlights: ['Direct signed APK package', 'Up to 3 devices on one ₹69 pass'],
  },
];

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

        <div className="showcase-platform-grid">
          {PLATFORMS.map((item) => (
            <article key={item.id} className="glass-card showcase-platform-card">
              <div className="showcase-card-top">
                <span className="showcase-index">{item.index}</span>
                <span className="showcase-icon-badge" aria-hidden="true">
                  <PlatformIcon platform={item.id} />
                </span>
              </div>

              <h3 className="showcase-card-title">{item.title}</h3>
              <p className="showcase-card-runtime">{item.runtime}</p>
              <p className="showcase-card-summary">{item.summary}</p>

              <ul className="showcase-card-list">
                {item.highlights.map((line) => (
                  <li key={line}>
                    <CheckIcon size={14} />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>

              <div className="showcase-card-foot">
                <code>{item.artifact}</code>
                <span>Signed Release</span>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
};
