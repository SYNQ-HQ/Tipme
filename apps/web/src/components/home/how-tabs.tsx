'use client';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

type View = 'tipped' | 'tipping';

const TABS: { value: View; label: string }[] = [
  { value: 'tipped', label: 'If you get tipped' },
  { value: 'tipping', label: 'If you’re tipping' },
];

/**
 * Home's steps, one set at a time, as WAI-ARIA tabs: arrows, Home and End move and choose, and only
 * the chosen tab is a tab stop. Both sets arrive already rendered by the server and the tabs only
 * hide one, so nothing here fetches and the first set is in the HTML.
 */
export function HowTabs({
  tipped,
  tipping,
}: {
  tipped: ReactNode;
  tipping: ReactNode;
}) {
  const [view, setView] = useState<View>('tipped');
  const buttons = useRef<Record<View, HTMLButtonElement | null>>({
    tipped: null,
    tipping: null,
  });

  const choose = (next: View, focus: boolean) => {
    setView(next);
    if (focus) buttons.current[next]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const at = TABS.findIndex((tab) => tab.value === view);
    let next = at;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
      next = (at + 1) % TABS.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      next = (at - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = TABS.length - 1;
    else return;
    event.preventDefault();
    choose(TABS[next]!.value, true);
  };

  return (
    <>
      <div className="home-section-head">
        <div className="home-section-head__title">
          <span className="home-kicker">How it works</span>
          <h2 id="how-title" className="home-h2">
            {view === 'tipping'
              ? 'Tip in three steps.'
              : 'Tipped in three steps.'}
          </h2>
        </div>
        <div className="home-tabs" role="tablist" aria-label="Choose your side">
          {TABS.map((tab) => (
            <button
              key={tab.value}
              ref={(el) => {
                buttons.current[tab.value] = el;
              }}
              type="button"
              role="tab"
              id={`how-tab-${tab.value}`}
              aria-selected={view === tab.value}
              aria-controls={`how-panel-${tab.value}`}
              tabIndex={view === tab.value ? 0 : -1}
              className="home-tab"
              onClick={() => choose(tab.value, false)}
              onKeyDown={onKeyDown}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>
      {TABS.map((tab) => (
        <div
          key={tab.value}
          role="tabpanel"
          id={`how-panel-${tab.value}`}
          aria-labelledby={`how-tab-${tab.value}`}
          hidden={view !== tab.value}
        >
          {tab.value === 'tipped' ? tipped : tipping}
        </div>
      ))}
    </>
  );
}
