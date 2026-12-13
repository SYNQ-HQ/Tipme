'use client';
import type { TipsModel } from '@/app/dashboard/tips/use-tips';
import { useRecipient } from '@/components/account/recipient-context';
import { formatNaira } from '@/lib/demo-amount';
import { tipCountWord, stampLine, tipsSentence } from '@/lib/poster-tips';
import { usePlanFees } from '@/lib/use-plan-fees';
import { Chip } from '../chip';
import { PosterSticker } from '../poster-sticker';
import { Stamp } from '../stamp';
import { useCountUp } from '../lower/use-count-up';

/**
 * The poster Tips' head (reference lhd on #/tips): chip, heading, the count of every tip, one
 * sentence and, once there is a tip, today's and this week's stamps. The count and the stamps come
 * from the API's totals, never from the page of rows shown below.
 */
export function TipsHead({ model }: { model: TipsModel }) {
  const { profile } = useRecipient();
  const fees = usePlanFees();
  const totals = model.totals.data;
  const allCount = totals?.allCount ?? null;
  const counted = useCountUp(allCount);
  // What the person keeps comes from the live plan fee. A failed or pending read says nothing about
  // it (plan flag F2): never the coded default.
  const rate =
    fees.state === 'read'
      ? profile.plan === 'pro'
        ? fees.fees.proPercent
        : fees.fees.freePercent
      : null;
  const sentence = totals
    ? tipsSentence({
        allCount: totals.allCount,
        withNoteCount: totals.withNoteCount,
        keepPercent: rate === null ? null : 100 - rate,
      })
    : null;

  return (
    <section className="dpt-hd" aria-labelledby="dpt-hi">
      <PosterSticker
        kind="heart"
        style={
          { top: '4%', right: '6%', '--sr': '12deg' } as React.CSSProperties
        }
      />
      <Chip>Newest first</Chip>
      <h1 id="dpt-hi" className="dp-hi dp-rl" tabIndex={-1}>
        Every tip. Every note.
      </h1>
      <div className="dpt-big dp-rl" data-testid="tips-count">
        <span>{counted ?? 0}</span>
        <span className="dpt-unit">{tipCountWord(allCount ?? 0)}</span>
      </div>
      {sentence && (
        <p className="dp-say dp-rl" data-testid="tips-sentence">
          {sentence.lead}
          <em>{sentence.em}</em>
          {sentence.tail}
        </p>
      )}
      {totals && totals.allCount > 0 && (
        <div className="dp-stamps dp-rv" data-testid="tips-stamps">
          <Stamp
            label="Today"
            value={stampLine(totals.today.count)}
            change={{
              text: `${formatNaira(totals.today.keptMinor)} kept`,
              tone: '',
            }}
          />
          <Stamp
            label="This week"
            value={stampLine(totals.thisWeek.count)}
            change={{
              text: `${formatNaira(totals.thisWeek.keptMinor)} kept`,
              tone: '',
            }}
          />
        </div>
      )}
    </section>
  );
}
