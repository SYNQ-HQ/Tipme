'use client';
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { HOW_STEPS } from '@/lib/landing/copy';

const TABS = [
  { id: 'get', label: 'If you get tipped' },
  { id: 'give', label: 'If you’re tipping' },
] as const;

/**
 * "Tipped in three steps": the heading (server HTML, passed in) beside two tabs, and the three
 * stacking step cards of the chosen tab. Arrow keys move between the tabs; only the selected tab
 * is a tab stop. The driver stacks the cards of the panel that is not hidden.
 */
export function HowTabs({ heading }: { heading: ReactNode }) {
  const [sel, setSel] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const n = (i + 1) % TABS.length;
    setSel(n);
    refs.current[n]?.focus();
  };

  return (
    <>
      <div className="head">
        {heading}
        <div className="tabs rr" role="tablist" aria-label="Who are you">
          {TABS.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={sel === i}
              aria-controls={`panel-${t.id}`}
              tabIndex={sel === i ? 0 : -1}
              onClick={() => setSel(i)}
              onKeyDown={(e) => onKey(e, i)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {TABS.map((t, p) => (
        <div
          key={t.id}
          className="steps"
          role="tabpanel"
          id={`panel-${t.id}`}
          aria-labelledby={`tab-${t.id}`}
          hidden={sel !== p}
        >
          {HOW_STEPS[t.id].map(([title, body], i) => (
            <div
              key={title}
              className="step"
              style={{ '--i': i } as CSSProperties}
            >
              <div>
                <h3>{title}</h3>
                <p>{body}</p>
              </div>
              <div className="n" aria-hidden="true">
                {i + 1}
              </div>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
