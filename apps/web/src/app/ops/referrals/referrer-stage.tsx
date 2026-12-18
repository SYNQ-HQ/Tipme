import type { RefObject } from 'react';
import type { ReferralStage } from '@tipme/contracts';
import { Button } from '@tipme/ui';
import {
  STAGE_PICKS,
  opsStageSay,
  stageCounts,
  withStage,
  type StagePick,
} from '@/lib/referral-stages';

/*
 * A referrer's referrals by stage (owner approved 18 Dec 2026, board F2): the Stage select in the
 * ops-filters form, and the line or empty state above the table. Each referral once, under the
 * API's `stage` (the furthest reached); an excluded one stays under its stage with its badge. No
 * hooks and no imports beyond the design system and the stage helper, so tests render it.
 */

type Props = {
  rows: readonly { stage: ReferralStage }[];
  pick: StagePick;
  onPick: (pick: StagePick) => void;
  /** Where Show all puts focus, since it leaves the page as it is pressed. */
  selectRef: RefObject<HTMLSelectElement | null>;
};

export function StageSelect({
  id,
  rows,
  pick,
  onPick,
  selectRef,
}: Props & { id: string }) {
  const counts = stageCounts(rows);
  return (
    <div className="tm-field">
      <label htmlFor={`${id}-stage`}>Stage</label>
      <p id={`${id}-stage-hint`} className="tm-hint">
        By the furthest stage reached. Changes the list at once.
      </p>
      <select
        ref={selectRef}
        id={`${id}-stage`}
        className="tm-input"
        aria-describedby={`${id}-stage-hint`}
        value={pick}
        onChange={(event) => onPick(event.target.value as StagePick)}
      >
        {STAGE_PICKS.map((stage) => (
          <option key={stage.value} value={stage.value}>
            {`${stage.full} · ${counts[stage.value]}`}
          </option>
        ))}
      </select>
    </div>
  );
}

export function StageNote({ rows, pick, onPick, selectRef }: Props) {
  const shown = withStage(rows, pick).length;
  return (
    <>
      <p role="status" className="tm-hint ops-referrals-say">
        {opsStageSay(pick, shown, rows.length)}
      </p>
      {shown === 0 && (
        <div className="ops-referrals-none">
          <h3>No referrals at this stage</h3>
          <p className="tm-hint">Pick another stage, or All.</p>
          <Button
            variant="secondary"
            onClick={() => {
              onPick('all');
              selectRef.current?.focus();
            }}
          >
            Show all
          </Button>
        </div>
      )}
    </>
  );
}
