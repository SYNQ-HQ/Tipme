'use client';
import { useLayoutEffect, useRef, useState } from 'react';

/**
 * On today, to try: a manager switches people on shift, and the location page lists them first
 * (PR B6). An example: made-up names, nothing saved. When the order changes, each row glides from
 * where it was to where it goes (measured before and after: FLIP); with reduced motion it simply
 * moves.
 */
// PLACEHOLDER (sample people, owner to approve).
const TEAM = [
  { name: 'Chioma', role: 'Server' },
  { name: 'Musa', role: 'Barista' },
  { name: 'Efe', role: 'Bartender' },
  { name: 'Tunde', role: 'Chef' },
] as const;

export function OnTodayDemo() {
  const [on, setOn] = useState<string[]>(['Chioma', 'Efe']);
  const rows = useRef<Record<string, HTMLLIElement | null>>({});
  const before = useRef<Record<string, number> | null>(null);

  const ordered = [...TEAM].sort(
    (a, b) => Number(on.includes(b.name)) - Number(on.includes(a.name)),
  );

  // After the new order is in the page: start each moved row where it was, and let it glide.
  useLayoutEffect(() => {
    const was = before.current;
    before.current = null;
    if (!was || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      return;
    for (const [name, row] of Object.entries(rows.current)) {
      if (!row || was[name] === undefined) continue;
      const delta = was[name] - row.getBoundingClientRect().top;
      if (Math.abs(delta) < 1) continue;
      row.animate(
        [{ transform: `translateY(${delta}px)` }, { transform: 'none' }],
        { duration: 520, easing: 'cubic-bezier(0.3, 1.2, 0.5, 1)' },
      );
    }
  }, [on]);

  const toggle = (name: string, active: boolean) => {
    // Where every row is now, before the order changes.
    const tops: Record<string, number> = {};
    for (const [key, row] of Object.entries(rows.current))
      if (row) tops[key] = row.getBoundingClientRect().top;
    before.current = tops;
    setOn(active ? on.filter((n) => n !== name) : [...on, name]);
  };

  return (
    <ul className="ontoday" aria-label="On today (example)">
      {ordered.map((person) => {
        const active = on.includes(person.name);
        return (
          <li
            key={person.name}
            ref={(el) => {
              rows.current[person.name] = el;
            }}
            className="ontoday__row"
            data-on={active || undefined}
          >
            <span className="ontoday__who">
              <strong>{person.name}</strong> · {person.role}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={active}
              aria-label={`${person.name} on shift`}
              className="ontoday__switch"
              onClick={() => toggle(person.name, active)}
            >
              <span className="ontoday__knob" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
