'use client';
import { useState } from 'react';
import type { TipsModel } from '@/app/dashboard/tips/use-tips';
import { tapeNotes } from '@/lib/poster-tips';
import { Tape, type TapeItem } from '../tape';

type Notes = ReturnType<typeof tapeNotes>;

/**
 * The tape of notes under the head: up to 10 readable notes from the All list's first page. It
 * keeps the last All list's notes while a filter or search is on, so the band doesn't come and go.
 * A hidden or reported note is null on its row, so it is never here.
 */
export function TipsTape({ model }: { model: TipsModel }) {
  const [notes, setNotes] = useState<{ from: unknown; list: Notes }>({
    from: null,
    list: [],
  });
  if (
    model.filter === 'all' &&
    !model.searched &&
    model.items &&
    notes.from !== model.items
  )
    setNotes({ from: model.items, list: tapeNotes(model.items) });
  const items: TapeItem[] = notes.list.map((n) => ({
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
