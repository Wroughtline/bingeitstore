import React from 'react';
import { BingeWord, renderBingeWords } from './BingeWord';
import { ArrowRightIcon, ClockIcon, DownloadIcon, GiftIcon, PlayIcon, UsersIcon } from './Icons';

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
    title: 'Install & binge',
    desc: 'Open app, sign in once, and stream.',
    icon: <PlayIcon size={15} />,
  },
];

export const CaptureShowcase: React.FC = () => {
  return (
    <section id="showcase" className="editorial-section">
      <div className="container">
        <div className="section-header-block">
          <h2 className="section-display">
            HOW TO <BingeWord>BINGE</BingeWord> ?
          </h2>
        </div>

        <div className="binge-flow-box">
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

          <p className="binge-flow-note">
            <ClockIcon size={14} />
            <span>First login to the app takes 30–40 sec—wait briefly without closing it.</span>
          </p>
        </div>
      </div>
    </section>
  );
};
