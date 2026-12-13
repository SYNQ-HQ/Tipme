import type { TipsModel } from '@/app/dashboard/tips/use-tips';
import type { PosterTipsPhase } from '@/lib/poster-tips';

/** The ropes and the wall, and the empty states. Task 1 stub; Task 5 builds it. */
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
  void model;
  void phase;
  void onOpen;
  return <div className="dpt-feed" aria-busy={phase === 'loading'} />;
}
