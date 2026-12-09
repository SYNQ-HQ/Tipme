'use client';
import { useState } from 'react';

/**
 * On today, to try: a manager switches people on shift, and the location page lists them first
 * (PR B6). An example: made-up names, nothing saved.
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
  const ordered = [...TEAM].sort(
    (a, b) => Number(on.includes(b.name)) - Number(on.includes(a.name)),
  );
  return (
    <ul className="ontoday" aria-label="On today (example)">
      {ordered.map((person) => {
        const active = on.includes(person.name);
        return (
          <li
            key={person.name}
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
              onClick={() =>
                setOn(
                  active
                    ? on.filter((n) => n !== person.name)
                    : [...on, person.name],
                )
              }
            >
              <span className="ontoday__knob" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
