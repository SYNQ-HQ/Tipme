'use client';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

/**
 * Tabs in the marketing design system (WAI-ARIA): arrows, Home and End move and choose, and only
 * the chosen tab is a tab stop. Every panel is server HTML; the tabs only hide the others.
 */
export function V2Tabs({
  label,
  id,
  tabs,
}: {
  label: string;
  id: string;
  tabs: readonly { value: string; label: string; panel: ReactNode }[];
}) {
  const [chosen, setChosen] = useState(tabs[0]?.value ?? '');
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const at = tabs.findIndex((tab) => tab.value === chosen);
    let next = at;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
      next = (at + 1) % tabs.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      next = (at - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    const value = tabs[next]?.value;
    if (!value) return;
    setChosen(value);
    buttons.current[value]?.focus();
  };

  return (
    <>
      <div className="v2-tabs" role="tablist" aria-label={label}>
        {tabs.map((tab) => (
          <button
            key={tab.value}
            ref={(el) => {
              buttons.current[tab.value] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-tab-${tab.value}`}
            aria-selected={chosen === tab.value}
            aria-controls={`${id}-panel-${tab.value}`}
            tabIndex={chosen === tab.value ? 0 : -1}
            className="v2-tab"
            onClick={() => setChosen(tab.value)}
            onKeyDown={onKeyDown}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.value}
          role="tabpanel"
          id={`${id}-panel-${tab.value}`}
          aria-labelledby={`${id}-tab-${tab.value}`}
          hidden={chosen !== tab.value}
          className="v2-tabpanel"
        >
          {tab.panel}
        </div>
      ))}
    </>
  );
}
