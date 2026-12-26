'use client';
import { LOOK_LABEL, LOOKS } from '@/lib/dashboard-redesign';
import { useLook } from './use-look';

/** How TipMe looks in this browser. */
export function SettingsDevice() {
  const [look, choose] = useLook();
  return (
    <div className="dr-panel dr-setnarrow">
      <h2 id="dr-look">Dashboard colour</h2>
      <p className="dr-soft">
        How TipMe looks to you. Your page doesn’t change.
      </p>
      <div className="dr-looktiles" role="group" aria-labelledby="dr-look">
        {LOOKS.map((each) => (
          <button
            key={each}
            type="button"
            data-look-tile={each}
            aria-pressed={look === each}
            onClick={() => choose(each)}
          >
            <i aria-hidden="true">
              <b />
              <b />
            </i>
            {LOOK_LABEL[each]}
          </button>
        ))}
      </div>
      <p className="dr-fine">
        This stays in this browser. Your phone and your computer can differ.
      </p>
    </div>
  );
}
