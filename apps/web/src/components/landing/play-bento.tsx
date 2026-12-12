import { DEFAULT_PLAN_FEE_PERCENTS } from '@/lib/fee-share';
import { FeeCalc, FeeCalcTile } from './fee-calc';
import { HoldToTip } from './hold-to-tip';
import { NoteStack } from './note-stack';
import { CurrencySwitch, PlayState } from './play-state';
import { QrFlip } from './qr-flip';
import { WithFees, type FeesInput } from './with-fees';

/**
 * "Don't read about it. Play with it." The lilac scene: a heading with the currency switch, then
 * four tiles to play with (fee calculator, hold to tip, QR flip, note stack). The heading is
 * server HTML; the tiles are small client islands sharing the chosen currency.
 */
export function PlayBento({
  fees = DEFAULT_PLAN_FEE_PERCENTS,
}: {
  fees?: FeesInput;
}) {
  return (
    <PlayState>
      <div className="wrap">
        <section
          className="sec play"
          id="play"
          data-scene="lilac"
          aria-labelledby="playH"
        >
          <div className="head">
            <h2 className="h2 rl" id="playH">
              Don’t read about it. Play with it.
            </h2>
            <CurrencySwitch />
          </div>
          <div className="bento">
            <FeeCalcTile>
              <WithFees fees={fees}>{(f) => <FeeCalc fees={f} />}</WithFees>
            </FeeCalcTile>
            <HoldToTip />
            <QrFlip />
            <NoteStack />
          </div>
        </section>
      </div>
    </PlayState>
  );
}
