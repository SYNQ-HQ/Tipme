import { FeeCalc } from './fee-calc';
import { HoldToTip } from './hold-to-tip';
import { NoteStack } from './note-stack';
import { CurrencySwitch, PlayState } from './play-state';
import { QrFlip } from './qr-flip';

/**
 * "Don't read about it. Play with it." The lilac scene: a heading with the currency switch, then
 * four tiles to play with (fee calculator, hold to tip, QR flip, note stack). The heading is
 * server HTML; the tiles are small client islands sharing the chosen currency.
 */
export function PlayBento() {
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
            <FeeCalc />
            <HoldToTip />
            <QrFlip />
            <NoteStack />
          </div>
        </section>
      </div>
    </PlayState>
  );
}
