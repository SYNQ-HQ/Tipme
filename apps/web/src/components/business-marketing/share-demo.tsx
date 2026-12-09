'use client';
import { useId, useState, type CSSProperties } from 'react';

/**
 * The share agreement, to try (for-businesses; redone 10 Dec 2026). The business proposes a part
 * of what a person receives after TipMe's fee, from the fixed options the database allows
 * (SHARE_OPTIONS_BPS, passed in as percentages), and nothing changes until the person accepts.
 * An example: nothing is saved. Percentages only: the page states no money.
 */
export function ShareDemo({
  options,
  person,
  role,
  business,
  noticeDays,
}: {
  options: readonly number[];
  person: string;
  role: string;
  business: string;
  noticeDays: number;
}) {
  const id = useId();
  const [index, setIndex] = useState(Math.min(1, options.length - 1));
  const [agreed, setAgreed] = useState(false);
  const takes = options[index] ?? 0;
  const keeps = 100 - takes;

  const status = takes === 0 ? 'none' : agreed ? 'agreed' : 'waiting';

  return (
    <div className="share" role="group" aria-label="Try a share (example)">
      <div className="share__who">
        <span className="share__face" aria-hidden="true">
          {person.slice(0, 1)}
        </span>
        <div className="share__name">
          <strong>{person}</strong>
          <span>
            {role} at {business}
          </span>
        </div>
        <span className="share__status" data-status={status} aria-live="polite">
          {status === 'none'
            ? 'No share'
            : status === 'agreed'
              ? 'Agreed'
              : `Waiting for ${person}`}
        </span>
      </div>

      <div
        className="share__split"
        aria-hidden="true"
        style={
          {
            '--take': takes,
            '--take-on': takes === 0 ? 0 : 1,
          } as CSSProperties
        }
      >
        <div className="share__part share__part--keep">
          <span className="share__pct">{keeps}%</span>
          <span className="share__who-label">{person} keeps</span>
        </div>
        <div
          className="share__part share__part--take"
          data-empty={takes === 0 || undefined}
        >
          <span className="share__pct">{takes}%</span>
          <span className="share__who-label">{business}</span>
        </div>
      </div>

      <div className="share__control">
        <label className="share__label" htmlFor={id}>
          Your proposal
        </label>
        <input
          id={id}
          className="share__range"
          type="range"
          min={0}
          max={options.length - 1}
          step={1}
          value={index}
          aria-valuetext={`${person} keeps ${keeps}%, ${business} takes ${takes}%`}
          style={
            {
              '--fill': `${(index / Math.max(1, options.length - 1)) * 100}%`,
            } as CSSProperties
          }
          onChange={(event) => {
            setIndex(Number(event.target.value));
            setAgreed(false);
          }}
        />
        <div className="share__ticks" aria-hidden="true">
          {options.map((option, i) => (
            <button
              key={option}
              type="button"
              tabIndex={-1}
              style={
                {
                  '--at': i / Math.max(1, options.length - 1),
                } as CSSProperties
              }
              className="share__tick"
              data-on={i === index || undefined}
              onClick={() => {
                setIndex(i);
                setAgreed(false);
              }}
            >
              {100 - option}/{option}
            </button>
          ))}
        </div>
      </div>

      <div className="share__foot">
        <p className="share__sentence">
          {status === 'none'
            ? `${person} keeps all of it.`
            : status === 'agreed'
              ? `${person} accepted. It starts at least ${noticeDays} days after you proposed it.`
              : `Nothing changes until ${person} accepts.`}
        </p>
        {status === 'waiting' && (
          <button
            type="button"
            className="tm-button tm-button--continue tm-button--sm"
            onClick={() => setAgreed(true)}
          >
            {person} accepts
          </button>
        )}
      </div>
    </div>
  );
}
