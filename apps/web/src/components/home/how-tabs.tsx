'use client';
import type { ReactNode } from 'react';
import { V2Tabs } from '@/components/marketing/v2-tabs';

/**
 * Home's steps, one set at a time, on the shared marketing tabs (a sliding pill, panels that
 * cross-fade in place). The heading follows the chosen side.
 */
export function HowTabs({
  tipped,
  tipping,
}: {
  tipped: ReactNode;
  tipping: ReactNode;
}) {
  return (
    <V2Tabs
      id="how"
      label="Choose your side"
      tabs={[
        { value: 'tipped', label: 'If you get tipped', panel: tipped },
        { value: 'tipping', label: 'If you’re tipping', panel: tipping },
      ]}
      head={(view) => (
        <div className="home-section-head__title">
          <span className="v2-kicker">How it works</span>
          <h2 id="how-title" className="v2-h2">
            {view === 'tipping'
              ? 'Tip in three steps.'
              : 'Tipped in three steps.'}
          </h2>
        </div>
      )}
    />
  );
}
