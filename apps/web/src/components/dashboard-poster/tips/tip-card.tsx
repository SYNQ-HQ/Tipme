import type { CSSProperties } from 'react';
import type { MyTipRow } from '@tipme/contracts';
import { Amount, maskAmounts, useAmountsHidden } from '../hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import { tipWhen } from '@/lib/poster-tips';

/** The wall's tilts, in the reference's order (`rot`). */
export const TILTS = [-2.4, 1.6, -1, 2.6, -1.8, 0.8] as const;

/** What a screen reader hears for a tip that is not paid (the tag says the same in words). */
const STATE_WORDS = {
  paid: '',
  confirming: 'being checked',
  failed: 'declined',
  cancelled: 'expired',
} as const;

/** What a card shows of a tip: the poster Reports hang a week's notes with the same card. */
export type CardTip = Pick<
  MyTipRow,
  'tipId' | 'at' | 'supporterLabel' | 'note' | 'grossMinor' | 'state'
>;

/** A tip that is not paid says so in words, never by colour alone (plan flag F5). */
function Tag({ state }: { state: MyTipRow['state'] }) {
  if (state === 'paid') return null;
  if (state === 'confirming')
    return (
      <span className="dpt-tag dpt-tag-warn">
        <i className="dpt-dot" />
        Checking
      </span>
    );
  return (
    <span className="dpt-tag dpt-tag-bad">
      {state === 'failed' ? 'Declined' : 'Expired'}
    </span>
  );
}

/**
 * One tip as a card (reference wnote / wpill): a note on clipped paper, or a black pill when there
 * is no readable note. `note` is null for a hidden or reported note, so it is never shown here.
 */
export function TipCard({
  tip,
  index,
  now,
  rope,
  style,
  onOpen,
}: {
  tip: CardTip;
  /** Its place in the whole list: the data-i the rope layout reads. */
  index: number;
  now: number;
  /** On a rope: the rope layout sets the lean, not the wall's tilt. */
  rope: boolean;
  style?: CSSProperties;
  onOpen: (tipId: string, from?: HTMLElement) => void;
}) {
  const when = tipWhen(tip.at, now);
  const tilt = TILTS[index % TILTS.length] ?? 0;
  const vars = (
    rope ? {} : { '--r': `${tip.note ? tilt : tilt / 2}deg` }
  ) as CSSProperties;
  const status = STATE_WORDS[tip.state];
  const hidden = useAmountsHidden();
  const named = `${formatNaira(tip.grossMinor)} tip from ${tip.supporterLabel ?? 'Anonymous supporter'}, ${when}${status ? `, ${status}` : ''}`;
  const label = hidden ? maskAmounts(named) : named;
  const noteId = `dpt-note-${tip.tipId}`;
  const base = `dpt-card${rope ? ' dpt-rcard' : ''}`;
  if (tip.note)
    return (
      <button
        type="button"
        className={`${base} dpt-note dp-paper`}
        data-i={index}
        data-tip={tip.tipId}
        style={{ ...vars, ...style }}
        aria-label={label}
        aria-describedby={noteId}
        onClick={(e) => onOpen(tip.tipId, e.currentTarget)}
      >
        <span className="a">
          <Amount minor={tip.grossMinor} />
          <Tag state={tip.state} />
        </span>
        <q id={noteId}>{tip.note}</q>
        <small>
          — {tip.supporterLabel ?? 'Anonymous'} · {when}
        </small>
      </button>
    );
  return (
    <button
      type="button"
      className={`${base} dpt-pill${rope ? ' dp-paper' : ''}`}
      data-i={index}
      data-tip={tip.tipId}
      style={{ ...vars, ...style }}
      aria-label={label}
      onClick={(e) => onOpen(tip.tipId, e.currentTarget)}
    >
      <b>
        <Amount minor={tip.grossMinor} />
      </b>
      from {tip.supporterLabel ?? 'Anonymous supporter'}
      <span>{when}</span>
      <Tag state={tip.state} />
    </button>
  );
}
