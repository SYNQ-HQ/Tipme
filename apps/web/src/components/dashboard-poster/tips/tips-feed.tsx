'use client';
import type { TipsModel } from '@/app/dashboard/tips/use-tips';
import { Money } from '@/components/money';
import type { PosterTipsPhase } from '@/lib/poster-tips';
import { useRopeMode } from './use-rope-mode';

/**
 * The ropes and the wall, and the empty states. Task 4 stand-in: plain cards in the chosen layout's
 * container, so the bar can be tried against real lists; Task 5 builds the ropes and the wall.
 */
export function TipsFeed({
  model,
  phase,
  onOpen,
}: {
  model: TipsModel;
  phase: PosterTipsPhase;
  /** A card was tapped: the tip's id. */
  onOpen: (tipId: string) => void;
}) {
  const [ropes] = useRopeMode();
  return (
    <div className="dpt-feed" aria-busy={phase === 'loading'}>
      {phase === 'nomatch' && (
        <div className="dpt-empty">
          <b>Nothing matches</b>
          <span>Try another filter or search.</span>
        </div>
      )}
      {phase === 'list' && model.items && (
        <div className={ropes ? 'dpt-ropes' : 'dpt-wall'}>
          {model.items.map((tip) => (
            <button
              key={tip.tipId}
              type="button"
              className="dpt-card"
              onClick={() => onOpen(tip.tipId)}
            >
              <Money minor={tip.grossMinor} /> from{' '}
              {tip.supporterLabel ?? 'Anonymous'}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
