'use client';
import type { TipsModel } from '@/app/dashboard/tips/use-tips';
import { POSTER_PAGE, tapeNotes } from '@/lib/poster-tips';
import { Tape, type TapeItem } from '../tape';

/**
 * The tape of notes under the head: up to 10 readable notes from the All list's first page, built
 * from the list on screen each time. It is drawn only on the All list with no search, so it can
 * never keep a note that has since been hidden or reported (the API sends that note as null).
 */
export function TipsTape({ model }: { model: TipsModel }) {
  if (model.filter !== 'all' || model.searched || !model.items) return null;
  const items: TapeItem[] = tapeNotes(model.items.slice(0, POSTER_PAGE)).map(
    (n) => ({
      id: n.id,
      content: (
        <>
          “{n.note}” <b>{n.who}</b>
        </>
      ),
    }),
  );
  if (items.length === 0) return null;
  return (
    <div className="dpt-tapegap">
      <Tape items={items} tone="black" angle={-2.2} />
    </div>
  );
}
