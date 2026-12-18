'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { ActivityRow } from '@tipme/contracts';
import { formatNaira } from '@/lib/demo-amount';
import { OFFLINE_PROMPT, PUT_ONLINE } from '@/lib/poster-home';
import { rowTag, rowWhen } from '@/lib/poster-home-lower';
import { bankLine } from '@/lib/withdrawal-bank';
import { HEART_PATH, LowerIcon } from './icons';

const NONE: ReadonlySet<string> = new Set();

/** A row's tag: green, amber with a blinking dot, red, or quiet. */
function Tag({ row }: { row: ActivityRow }) {
  const tag = rowTag(row);
  return (
    <span className={`dp-tag dp-${tag.tone}`}>
      {tag.tone === 'warn' && <i className="dp-d" aria-hidden="true" />}
      {tag.text}
    </span>
  );
}

/**
 * "Your tips." list card (reference tipRow()): the five newest rows, each tip a link to its page,
 * with the supporter's note under their name when it is one of the latest notes read.
 */
export function TipList({
  rows,
  notesById,
  arriving = NONE,
  highlighted = NONE,
  onShare,
  offline = false,
}: {
  rows: ActivityRow[];
  notesById: ReadonlyMap<string, string>;
  arriving?: ReadonlySet<string>;
  highlighted?: ReadonlySet<string>;
  onShare: () => void;
  /** The page is offline (audit #17): no share prompt, the way to go online instead. */
  offline?: boolean;
}) {
  const [now] = useState(() => new Date());
  const shown = rows.slice(0, 5);
  // Rows below the first new tip follow it down, as today's activity list (transform only).
  const firstArriving = shown.findIndex(
    (row) => row.kind === 'tip' && arriving.has(row.id),
  );
  return (
    <div className="dp-card">
      <div className="dp-cardhead">
        <span className="dp-mute">Newest first</span>
        <Link href="/dashboard/tips">
          See all tips
          <LowerIcon name="chev" />
        </Link>
      </div>
      {shown.length === 0 ? (
        <div className="dp-empty">
          <svg viewBox="0 0 32 30" aria-hidden="true">
            <path
              fill="var(--pl)"
              stroke="var(--p)"
              strokeWidth="1.4"
              d={HEART_PATH}
            />
          </svg>
          <b>No tips yet</b>
          {offline ? (
            <>
              <span className="dp-mute">{OFFLINE_PROMPT}</span>
              <Link className="dp-lpill dp-p" href="/dashboard/settings#page">
                {PUT_ONLINE}
              </Link>
            </>
          ) : (
            <>
              <span className="dp-mute">
                Share your link or put your QR where people can see it.
              </span>
              <button type="button" className="dp-lpill dp-p" onClick={onShare}>
                <LowerIcon name="share" />
                Share my link
              </button>
            </>
          )}
        </div>
      ) : (
        <ul className="dp-tlist">
          {shown.map((row, index) => {
            const tip = row.kind === 'tip';
            const name = tip
              ? (row.supporterLabel ?? 'Anonymous supporter')
              : 'Withdrawal';
            const note = tip ? notesById.get(row.id) : undefined;
            const bank = tip ? null : bankLine(row.bank);
            const isArriving = tip && arriving.has(row.id);
            const className = [
              'dp-trow',
              isArriving ? 'activity-list__row--arriving' : '',
              !isArriving && firstArriving !== -1 && index > firstArriving
                ? 'activity-list__row--following'
                : '',
              tip && highlighted.has(row.id)
                ? 'activity-list__row--highlighted'
                : '',
            ]
              .filter(Boolean)
              .join(' ');
            const body = (
              <>
                <span
                  className={`dp-av${tip && row.supporterLabel?.trim() ? '' : ' dp-k'}`}
                  aria-hidden="true"
                >
                  {tip ? (
                    row.supporterLabel?.trim().charAt(0).toUpperCase() || '?'
                  ) : (
                    <LowerIcon name="withdraw" />
                  )}
                </span>
                <span className="dp-txt">
                  <b>{name}</b>
                  {note && <q>{note}</q>}
                  {/* Not shown: a tip's "€5 from abroad", TipMe takes naira only (plan flag F2). */}
                  <small>
                    {row.state === 'confirming' && tip
                      ? 'Being confirmed'
                      : rowWhen(row.at, now)}
                    {bank ? ` · ${bank}` : ''}
                  </small>
                </span>
                <span className="dp-r">
                  <b className="dp-num">
                    {tip ? '' : '−'}
                    {formatNaira(row.amountMinor)}
                  </b>
                  <Tag row={row} />
                </span>
              </>
            );
            return (
              <li key={`${row.kind}-${row.id}`}>
                {tip ? (
                  <Link
                    href={`/dashboard/tips/${row.id}`}
                    className={className}
                  >
                    {body}
                  </Link>
                ) : (
                  <div className={className}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
