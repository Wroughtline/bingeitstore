import React from 'react';

interface BingeWordProps {
  children?: string;
}

/**
 * Renders the copied `binge` (and `IT` when `children` ends in `it`) logo artwork
 * inline on exact typographic baseline, keeping screen-reader / DOM text intact.
 */
export const BingeWord: React.FC<BingeWordProps> = ({ children = 'binge' }) => {
  const raw = String(children || 'binge');
  const includeIt = /^bingeit$/i.test(raw.trim());

  return (
    <span className={`binge-inline${includeIt ? ' binge-inline--full' : ''}`}>
      <span className="sr-only">{raw}</span>
      <img
        src="/brand/binge-left.png"
        alt=""
        aria-hidden="true"
        className="binge-inline-img binge-inline-left"
        decoding="async"
      />
      {includeIt && (
        <img
          src="/brand/it-right.png"
          alt=""
          aria-hidden="true"
          className="binge-inline-img binge-inline-right"
          decoding="async"
        />
      )}
    </span>
  );
};

const BINGE_WORD_RE = /(\bbinge(?:it)?\b)/gi;

/**
 * Splits a string and renders every `binge` or `bingeIT`/`BingeIt` word
 * using the copied logo sprite graphics.
 */
export function renderBingeWords(text: string): React.ReactNode {
  if (!/binge/i.test(text)) return text;
  const parts = text.split(BINGE_WORD_RE);
  return parts.map((part, idx) =>
    /^binge(?:it)?$/i.test(part) ? (
      <BingeWord key={idx}>{part}</BingeWord>
    ) : (
      part
    )
  );
}
