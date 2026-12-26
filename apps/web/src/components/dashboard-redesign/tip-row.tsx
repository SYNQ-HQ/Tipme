'use client';
import type { MyTipRow } from '@tipme/contracts';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { noteWhen } from '@/lib/poster-home';
import { tipTag } from '@/lib/redesign-tips';
import { Money, Tag } from './parts';

/**
 * One tip in a list: who, their note (or when it came), and what the person keeps of it. A tip that
 * isn't paid shows what was sent, with a word beside it saying where it stands.
 */
export function TipRow({
  tip,
  now,
  onOpen,
}: {
  tip: MyTipRow;
  now: number;
  onOpen: (tipId: string, from: HTMLElement) => void;
}) {
  const tag = tipTag(tip.state);
  const name = tip.supporterLabel;
  const never = tip.state === 'failed' || tip.state === 'cancelled';
  return (
    <button
      type="button"
      className="dr-row"
      data-tip={tip.tipId}
      onClick={(e) => onOpen(tip.tipId, e.currentTarget)}
    >
      <span className="dr-row__face" aria-hidden="true">
        {name ? (
          (Array.from(name.trim())[0] ?? '').toUpperCase()
        ) : (
          <NavIcon name="tips" />
        )}
      </span>
      <span className="dr-row__words">
        <b>{name ?? 'Anonymous'}</b>
        <small>{tip.note ?? noteWhen(tip.at, new Date(now))}</small>
      </span>
      <span className="dr-row__end">
        <strong className={never ? 'dr-row__never' : undefined}>
          <Money minor={tip.state === 'paid' ? tip.netMinor : tip.grossMinor} />
        </strong>
        {tag && <Tag tone={tag.tone}>{tag.text}</Tag>}
      </span>
    </button>
  );
}
