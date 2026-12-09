'use client';
import { useState } from 'react';

/**
 * The share agreement, to try (for-businesses, 9 Dec 2026): the business may propose taking a part
 * of what a person receives after TipMe's fee, from the fixed options the database allows
 * (SHARE_OPTIONS_BPS, passed in). Nothing changes until the person agrees. Percentages only: the
 * page states no money.
 */
export function ShareDemo({
  options,
  person,
  business,
}: {
  options: readonly number[];
  person: string;
  business: string;
}) {
  const [takes, setTakes] = useState(options[1] ?? options[0] ?? 0);
  const keeps = 100 - takes;
  return (
    <div className="share">
      <div
        className="share__options"
        role="group"
        aria-label={`What ${business} proposes to take`}
      >
        {options.map((option) => (
          <button
            key={option}
            type="button"
            className="share__option"
            aria-pressed={option === takes}
            onClick={() => setTakes(option)}
          >
            {100 - option}/{option}
          </button>
        ))}
      </div>
      <div className="share__bar" aria-hidden="true">
        <span
          className="share__keep"
          style={{ transform: `scaleX(${keeps / 100})` }}
        />
      </div>
      <div className="share__legend" aria-hidden="true">
        <span>
          <i className="share__dot share__dot--keep" />
          {person} keeps {keeps}%
        </span>
        <span>
          <i className="share__dot share__dot--take" />
          {business} {takes}%
        </span>
      </div>
      <p className="share__sentence" aria-live="polite">
        {takes === 0
          ? `${person} keeps all of it.`
          : `Of what ${person} receives, they keep ${keeps}% and ${takes}% goes to ${business}.`}
      </p>
    </div>
  );
}
