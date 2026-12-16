'use client';
import { useContext, useId } from 'react';
import { Card } from '@tipme/ui';
import {
  PosterOnContext,
  useMomentsOn,
  usePosterCursor,
} from '@/components/dashboard-poster/device-prefs';
import type { PosterCursor } from '@/lib/dashboard-prefs';
import { useHintsOn } from '@/components/dashboard-poster/hints';

const CURSORS: readonly { value: PosterCursor; label: string }[] = [
  { value: 'heart', label: 'Heart' },
  { value: 'normal', label: 'Normal' },
];

/**
 * On this device (fix batch C, owner 14 Dec 2026): the poster dashboard's money moments switch and
 * its cursor, kept in this browser. Each applies at once, with no Save, everywhere in the poster
 * dashboard and in its other open tabs. Shown only inside the poster frame, where they do something.
 */
export function ThisDeviceSettings() {
  const posterOn = useContext(PosterOnContext);
  const id = useId();
  const [moments, setMoments] = useMomentsOn();
  const [cursor, setCursor] = usePosterCursor();
  // S1 (hints board, owner 15 Dec 2026): on while any tip is still to show; on brings every tip
  // back from the start, off ends them all now.
  const [tipsOn, setTipsOn] = useHintsOn();
  if (!posterOn) return null;
  return (
    <Card
      id="this-device"
      role="region"
      aria-labelledby={`${id}-title`}
      className="settings-section settings-device"
    >
      <h3 id={`${id}-title`}>On this device</h3>
      <p className="tm-hint">These stay in this browser and change at once.</p>
      {/* The whole row takes the tap; the switch's name is just its label, the line its hint. */}
      <label className="tip-remember" htmlFor={`${id}-moments`}>
        <input
          id={`${id}-moments`}
          type="checkbox"
          checked={moments}
          aria-labelledby={`${id}-moments-label`}
          aria-describedby={`${id}-moments-hint`}
          onChange={(e) => setMoments(e.target.checked)}
        />
        <span>
          <span id={`${id}-moments-label`}>Money moments</span>
          <small id={`${id}-moments-hint`}>
            Show a moment when a tip lands or held money is released.
          </small>
        </span>
      </label>
      <fieldset className="settings-device__cursor">
        <legend>Cursor</legend>
        {CURSORS.map(({ value, label }) => (
          <label
            key={value}
            className="tip-remember"
            htmlFor={`${id}-cursor-${value}`}
          >
            <input
              id={`${id}-cursor-${value}`}
              type="radio"
              name={`${id}-cursor`}
              checked={cursor === value}
              onChange={() => setCursor(value)}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <label className="tip-remember" htmlFor={`${id}-tips`}>
        <input
          id={`${id}-tips`}
          type="checkbox"
          checked={tipsOn}
          aria-labelledby={`${id}-tips-label`}
          aria-describedby={`${id}-tips-hint`}
          onChange={(e) => setTipsOn(e.target.checked)}
        />
        <span>
          <span id={`${id}-tips-label`}>Show tips again</span>
          <small id={`${id}-tips-hint`}>
            {tipsOn
              ? 'Small tips show beside hidden moves, like holding your balance. Each goes once you try it, or after 3 visits.'
              : 'Brings back the small tips beside hidden moves, like holding your balance.'}
          </small>
        </span>
      </label>
    </Card>
  );
}
