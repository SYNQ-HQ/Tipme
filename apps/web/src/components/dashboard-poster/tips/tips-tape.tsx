import type { MyTipRow } from '@tipme/contracts';
import { POSTER_PAGE, tapeNotes } from '@/lib/poster-tips';
import { Tape, type TapeItem } from '../tape';

/**
 * The tape of notes under the head: up to 10 readable notes from the All list's first page, as its
 * own read (`useTipsTape`), so it stays while the list below is filtered or searched and nothing
 * jumps (the reference builds it once from every tip). A hidden or reported note is null on its
 * row, so once the tape is read again it is gone.
 */
export function TipsTape({ rows }: { rows: MyTipRow[] | null }) {
  if (!rows) return null;
  const items: TapeItem[] = tapeNotes(rows.slice(0, POSTER_PAGE)).map((n) => ({
    id: n.id,
    content: (
      <>
        “{n.note}” <b>{n.who}</b>
      </>
    ),
  }));
  if (items.length === 0) return null;
  return (
    <div className="dpt-tapegap">
      <Tape items={items} tone="black" angle={-2.2} />
    </div>
  );
}
