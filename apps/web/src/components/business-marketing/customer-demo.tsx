'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * What a customer sees at a TipMe business, as one card you can press through (for-businesses,
 * 9 Dec 2026; simplified 10 Dec 2026 to one plain card, no phone frame and no step bar): the
 * business header and its verified line, the people (those on shift first, marked), the person's
 * tip, then an optional kind word with the business's one-tap tags.
 * An example only: the business and the people are made up, no amount is shown (the page states
 * no money), and nothing is sent anywhere.
 */

type Person = { name: string; role: string; tone: number; onShift: boolean };
type Step = 'pick' | 'tip' | 'note' | 'done';

// PLACEHOLDER (sample people, owner to approve): first names and roles only, as the page shows them.
// The people on shift come first, as the location page lists them.
const PEOPLE: Person[] = [
  { name: 'Chioma', role: 'Server', tone: 0, onShift: true },
  { name: 'Musa', role: 'Barista', tone: 1, onShift: true },
  { name: 'Efe', role: 'Bartender', tone: 2, onShift: true },
  { name: 'Tunde', role: 'Chef', tone: 3, onShift: false },
];

function Face({ person, big = false }: { person: Person; big?: boolean }) {
  return (
    <span
      className={big ? 'cd-face cd-face--big' : 'cd-face'}
      data-tone={person.tone}
      aria-hidden="true"
    >
      {person.name.slice(0, 1)}
    </span>
  );
}

export function CustomerDemo({
  business,
  location,
  tags,
}: {
  business: string;
  location: string;
  tags: readonly string[];
}) {
  const [step, setStep] = useState<Step>('pick');
  const [person, setPerson] = useState<Person>(PEOPLE[0]!);
  const [chosen, setChosen] = useState<string[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // After a press moves the phone on, focus goes to the new screen's heading (never on load).
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);

  const go = (next: Step) => {
    moved.current = true;
    setStep(next);
  };

  let screen: ReactNode;
  if (step === 'pick')
    screen = (
      <>
        <h3 className="cd-title" ref={heading} tabIndex={-1}>
          Who served you?
        </h3>
        <ul className="cd-people">
          {PEOPLE.map((p) => (
            <li key={p.name}>
              <button
                type="button"
                className="cd-person"
                onClick={() => {
                  setPerson(p);
                  go('tip');
                }}
              >
                <Face person={p} />
                <span className="cd-person__text">
                  <span className="cd-person__name">{p.name}</span>
                  <span className="cd-person__role">{p.role}</span>
                </span>
                {p.onShift && <span className="cd-shift">On shift</span>}
                <svg
                  className="cd-person__go"
                  viewBox="0 0 16 16"
                  width="16"
                  height="16"
                  aria-hidden="true"
                >
                  <path
                    d="M6 3.5L10.5 8 6 12.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  else if (step === 'tip')
    screen = (
      <div className="cd-center">
        <Face person={person} big />
        <h3 className="cd-title" ref={heading} tabIndex={-1}>
          Tip {person.name}
        </h3>
        <p className="cd-quiet">
          {person.role} at {business}. No account needed.
        </p>
        <button
          type="button"
          className="tm-button tm-button--continue tm-button--lg cd-wide"
          onClick={() => {
            setChosen([]);
            go('note');
          }}
        >
          Tip {person.name}
        </button>
        <button
          type="button"
          className="tm-button tm-button--quiet tm-button--sm"
          onClick={() => go('pick')}
        >
          Back
        </button>
      </div>
    );
  else if (step === 'note')
    screen = (
      <div className="cd-center">
        <span className="cd-sent" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22">
            <path
              d="M5 12.5l4.5 4.5L19 7.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <h3 className="cd-title" ref={heading} tabIndex={-1}>
          A kind word for {person.name}?
        </h3>
        <p className="cd-quiet">Optional. Tap any that fit.</p>
        <div className="cd-tags" role="group" aria-label="Kind words">
          {tags.map((tag) => {
            const on = chosen.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                className="cd-tag"
                aria-pressed={on}
                onClick={() =>
                  setChosen(
                    on ? chosen.filter((t) => t !== tag) : [...chosen, tag],
                  )
                }
              >
                {tag}
              </button>
            );
          })}
        </div>
        <div className="cd-row">
          <button
            type="button"
            className="tm-button tm-button--continue cd-grow"
            onClick={() => go('done')}
          >
            Send
          </button>
          <button
            type="button"
            className="tm-button tm-button--secondary"
            onClick={() => {
              setChosen([]);
              go('done');
            }}
          >
            Skip
          </button>
        </div>
      </div>
    );
  else
    screen = (
      <div className="cd-center">
        <span className="cd-heart" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="34" height="34">
            <path
              d="M12 21C5 16 2 12 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 4-3 8-10 13z"
              fill="currentColor"
            />
          </svg>
        </span>
        <h3 className="cd-title" ref={heading} tabIndex={-1}>
          Thank you!
        </h3>
        <p className="cd-quiet">
          {chosen.length
            ? `${person.name} gets your tip and your kind words: ${chosen.join(', ')}.`
            : `${person.name} gets your tip.`}
        </p>
        <button
          type="button"
          className="tm-button tm-button--secondary"
          onClick={() => go('pick')}
        >
          Start again
        </button>
      </div>
    );

  return (
    <div
      className="cd-card"
      role="group"
      aria-label={`Example: what a customer sees at ${business}. Nothing is paid.`}
    >
      {/* The business header: always above the people (QR-sticker fraud, DECISION-LOG 6 Nov). */}
      <div className="cd-head">
        <span className="cd-logo" aria-hidden="true">
          {business.slice(0, 1)}
        </span>
        <div>
          <p className="cd-biz">{business}</p>
          <p className="cd-where">{location}</p>
        </div>
        <span className="cd-verified">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              d="M8 1l1.8 1.3 2.2-.1.7 2.1 1.8 1.3-.7 2.1.7 2.1-1.8 1.3-.7 2.1-2.2-.1L8 15l-1.8-1.3-2.2.1-.7-2.1-1.8-1.3.7-2.1-.7-2.1 1.8-1.3.7-2.1 2.2.1z"
              fill="currentColor"
            />
            <path
              d="M5.3 8.2l1.8 1.8 3.6-3.7"
              fill="none"
              stroke="#fff"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Verified
        </span>
      </div>
      <div className="cd-screen" key={step}>
        {screen}
      </div>
    </div>
  );
}
