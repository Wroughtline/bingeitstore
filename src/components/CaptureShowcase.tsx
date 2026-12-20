import React, { useRef, useState } from 'react';
import { BingeWord, renderBingeWords } from './BingeWord';
import {
  ArrowRightIcon,
  ClockIcon,
  DownloadIcon,
  GiftIcon,
  PlatformIcon,
  PlayIcon,
  ShieldIcon,
  UsersIcon,
} from './Icons';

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

const FLOW_STEPS = [
  {
    num: '01',
    title: 'Sign in',
    desc: 'Log in with Google or verified email.',
    icon: <UsersIcon size={15} />,
  },
  {
    num: '02',
    title: 'Claim pass',
    desc: 'Activate free 15-day launch pass or key.',
    icon: <GiftIcon size={15} />,
  },
  {
    num: '03',
    title: 'Download',
    desc: 'Grab macOS, Windows, or Android installer.',
    icon: <DownloadIcon size={15} />,
  },
  {
    num: '04',
    title: 'Install',
    desc: 'Open installer; allow once if your system asks.',
    icon: <ShieldIcon size={15} />,
  },
  {
    num: '05',
    title: 'Open & sign in',
    desc: 'Same account, click Continue on the site, wait 30–40 sec.',
    icon: <PlayIcon size={15} />,
  },
];

const TUTORIAL_CHAPTERS = [
  { time: 0, stamp: '0:00', step: 'STEP 01', title: 'Sign in & claim pass' },
  { time: 5.5, stamp: '0:06', step: 'STEP 02', title: 'Download app' },
  { time: 11, stamp: '0:11', step: 'STEP 03', title: 'Install & allow once' },
  { time: 16.5, stamp: '0:17', step: 'STEP 04', title: 'Open app & sign in' },
  { time: 22, stamp: '0:22', step: 'STEP 05', title: 'Start binging' },
];

const INSTALL_GUIDES = [
  {
    id: 'macos',
    platform: 'macOS',
    steps: [
      'Open BingeIt-macOS.dmg (or unzip the ZIP) and drag BingeIt into Applications.',
      'Launch it. If macOS blocks it, go to System Settings → Privacy & Security → Open Anyway.',
    ],
  },
  {
    id: 'windows',
    platform: 'Windows',
    steps: [
      'Run BingeIt-windows-x64.exe (or the x86 build on 32-bit PCs).',
      'If "Windows protected your PC" appears, click More info → Run anyway.',
    ],
  },
  {
    id: 'android',
    platform: 'Android',
    steps: [
      'Tap BingeIt-android.apk to install, and allow installs from this source if asked.',
    ],
  },
];

const AFTER_INSTALL_STEPS = [
  {
    text: (
      <>
        Open <strong>BingeIt</strong> and log in with the <strong>same account</strong> you used on the site.
      </>
    ),
  },
  {
    text: (
      <>
        It takes you to the site in your browser — click <strong>Continue</strong>.
      </>
    ),
  },
  {
    text: (
      <>
        Go back to the app and wait <strong>30–40 sec</strong> for it to open.
      </>
    ),
  },
];

export const CaptureShowcase: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [activeChapter, setActiveChapter] = useState(0);
  const [activeGuide, setActiveGuide] = useState('macos');

  function seekChapter(index: number) {
    setActiveChapter(index);
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = TUTORIAL_CHAPTERS[index].time;
    video.play().catch(() => {});
  }

  function syncChapter() {
    const time = videoRef.current?.currentTime ?? 0;
    let next = 0;
    for (let i = 0; i < TUTORIAL_CHAPTERS.length; i += 1) {
      if (time + 0.05 >= TUTORIAL_CHAPTERS[i].time) next = i;
    }
    setActiveChapter(next);
  }

  return (
    <section id="showcase" className="editorial-section">
      <div className="container">
        <div className="section-header-block">
          <h2 className="section-display">
            HOW TO <BingeWord>BINGE</BingeWord> ?
          </h2>
        </div>

        <div className="binge-flow-box">
          <div className="binge-tutorial">
            <div className="binge-tutorial-frame">
              <video
                ref={videoRef}
                className="binge-tutorial-video"
                controls
                playsInline
                muted
                loop
                preload="metadata"
                poster="/videos/bingeit-tutorial-poster.jpg"
                onTimeUpdate={syncChapter}
                aria-label="BingeIt quick guide video tutorial"
              >
                <source src="/videos/bingeit-tutorial.mp4" type="video/mp4" />
                <track kind="captions" src="/videos/bingeit-tutorial.vtt" srcLang="en" label="English" />
              </video>
            </div>

            <div className="binge-tutorial-chapters" role="group" aria-label="Video chapters">
              {TUTORIAL_CHAPTERS.map((chapter, idx) => (
                <button
                  key={chapter.step}
                  type="button"
                  className={`binge-chapter${activeChapter === idx ? ' is-active' : ''}`}
                  aria-pressed={activeChapter === idx}
                  onClick={() => seekChapter(idx)}
                >
                  <span className="mono binge-chapter-time">
                    {chapter.stamp} · {chapter.step}
                  </span>
                  <strong className="binge-chapter-title">{chapter.title}</strong>
                </button>
              ))}
            </div>
          </div>

          <ol className="binge-flow" aria-label="How to download and start using BingeIt">
            {FLOW_STEPS.map((step, idx) => (
              <React.Fragment key={step.num}>
                <li className="binge-flow-node softly-surface">
                  <div className="binge-flow-top">
                    <span className="mono binge-flow-num">{step.num}</span>
                    <span className="binge-flow-icon" aria-hidden="true">
                      {step.icon}
                    </span>
                  </div>
                  <div className="binge-flow-copy">
                    <h3 className="binge-flow-title">{renderBingeWords(step.title)}</h3>
                    <p className="binge-flow-desc">{renderBingeWords(step.desc)}</p>
                  </div>
                </li>
                {idx < FLOW_STEPS.length - 1 && (
                  <li className="binge-flow-connector" aria-hidden="true">
                    <span className="binge-flow-arrow">
                      <ArrowRightIcon size={14} />
                    </span>
                  </li>
                )}
              </React.Fragment>
            ))}
          </ol>

          <div className="binge-install">
            <div className="binge-install-head">
              <h3 className="binge-install-heading">INSTALL GUIDE</h3>
              <div className="binge-install-tabs" role="tablist" aria-label="Install guide by device">
                {INSTALL_GUIDES.map((guide) => (
                  <button
                    key={guide.id}
                    type="button"
                    role="tab"
                    id={`install-tab-${guide.id}`}
                    aria-selected={activeGuide === guide.id}
                    aria-controls={`install-panel-${guide.id}`}
                    className={`binge-install-tab${activeGuide === guide.id ? ' is-active' : ''}`}
                    onClick={() => setActiveGuide(guide.id)}
                  >
                    <PlatformIcon platform={guide.platform} />
                    <span>{guide.platform}</span>
                  </button>
                ))}
              </div>
            </div>

            {INSTALL_GUIDES.map((guide) => (
              <div
                key={guide.id}
                className="binge-install-panel"
                id={`install-panel-${guide.id}`}
                role="tabpanel"
                aria-labelledby={`install-tab-${guide.id}`}
                hidden={activeGuide !== guide.id}
              >
                <ol className="binge-install-steps">
                  {guide.steps.map((step, idx) => (
                    <li key={idx} className="binge-install-step">
                      <span className="mono binge-install-num" aria-hidden="true">
                        {idx + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}

            <div className="binge-after">
              <div className="binge-after-head">
                <span className="mono binge-after-kicker">AFTER INSTALL</span>
                <h4 className="binge-after-title">Open the app &amp; sign in</h4>
              </div>
              <ol className="binge-after-steps">
                {AFTER_INSTALL_STEPS.map((step, idx) => (
                  <li key={idx} className="binge-after-step">
                    <span className="mono binge-install-num" aria-hidden="true">
                      {idx + 1}
                    </span>
                    <span>{step.text}</span>
                  </li>
                ))}
              </ol>
            </div>

            <p className="binge-install-hint">
              <ShieldIcon size={14} />
              <span>
                One-time warning? That&apos;s normal — BingeIt installs directly, not through an app store. Use{' '}
                <strong>Open Anyway</strong>, <strong>Run anyway</strong>, or <strong>Allow from source</strong>.
              </span>
            </p>
          </div>

          <p className="binge-flow-note">
            <ClockIcon size={14} />
            <span>First login to the app takes 30–40 sec—wait briefly without closing it.</span>
          </p>
        </div>
      </div>
    </section>
  );
};
