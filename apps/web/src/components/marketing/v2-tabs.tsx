'use client';
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

/**
 * Tabs in the marketing design system (WAI-ARIA): arrows, Home and End move and choose, and only
 * the chosen tab is a tab stop. A purple pill slides to the chosen tab. Every panel is server
 * HTML and they sit stacked in one place: the chosen one fades in with its cards rising one after
 * another, the others fade out and are inert (never focused or read), so the section never jumps
 * in height (marketing-v2.css). `head` renders beside the tabs, given the chosen value.
 */
export function V2Tabs({
  label,
  id,
  tabs,
  head,
  onChange,
}: {
  label: string;
  id: string;
  tabs: readonly { value: string; label: string; panel: ReactNode }[];
  head?: (value: string) => ReactNode;
  onChange?: (value: string) => void;
}) {
  const [chosen, setChosen] = useState(tabs[0]?.value ?? '');
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});
  const list = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);

  // The pill follows the chosen tab, and the tabs' size as the window changes.
  useLayoutEffect(() => {
    const place = () => {
      const button = buttons.current[chosen];
      if (button) setThumb({ x: button.offsetLeft, w: button.offsetWidth });
    };
    place();
    const box = list.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(place);
    observer.observe(box);
    return () => observer.disconnect();
  }, [chosen]);

  const choose = (value: string, focus: boolean) => {
    setChosen(value);
    onChange?.(value);
    if (focus) buttons.current[value]?.focus();
  };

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
    if (value) choose(value, true);
  };

  const tablist = (
    <div
      className="v2-tabs"
      role="tablist"
      aria-label={label}
      ref={list}
      data-ready={thumb ? 'true' : undefined}
      style={
        thumb
          ? ({
              '--tab-x': `${thumb.x}px`,
              '--tab-w': `${thumb.w}px`,
            } as CSSProperties)
          : undefined
      }
    >
      <span className="v2-tabs__thumb" aria-hidden="true" />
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
          onClick={() => choose(tab.value, false)}
          onKeyDown={onKeyDown}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );

  return (
    <>
      {head ? (
        <div className="v2-tabs-row">
          {head(chosen)}
          {tablist}
        </div>
      ) : (
        tablist
      )}
      <div className="v2-panels">
        {tabs.map((tab) => {
          const on = chosen === tab.value;
          return (
            <div
              key={tab.value}
              role="tabpanel"
              id={`${id}-panel-${tab.value}`}
              aria-labelledby={`${id}-tab-${tab.value}`}
              className="v2-tabpanel"
              data-on={on ? 'true' : undefined}
              inert={!on}
              aria-hidden={on ? undefined : true}
            >
              {tab.panel}
            </div>
          );
        })}
      </div>
    </>
  );
}
