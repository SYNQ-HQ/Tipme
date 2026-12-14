'use client';
import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import type { WeekNote } from '@/components/dashboard/week-notes';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { reportTape } from '@/lib/poster-reports';
import { Tape } from '../tape';
import { Ropes } from '../tips/tips-feed';
import type { CardTip } from '../tips/tip-card';

const noSubscribe = () => () => {};

/** The week's notes along the tilted tape under the head (reference ltape … 'gap'). */
export function ReportTape({ notes }: { notes: WeekNote[] | null }) {
  if (!notes) return null;
  const items = reportTape(notes).map((n) => ({
    id: n.id,
    content: (
      <>
        “{n.note}” <b>{n.who}</b>
      </>
    ),
  }));
  if (items.length === 0) return null;
  return (
    <div className="dpr-tapegap">
      <Tape items={items} tone="black" angle={-2.2} />
    </div>
  );
}

/**
 * The notes on ropes under a heading: the week's "What they said." (reference
 * ropeHtml(d.notes.slice(0, 8))) or the month's "The notes you kept." (slice(0, 6)), on the poster
 * Tips' own ropes and cards. A card opens that tip's sheet on Tips (/dashboard/tips/<id>).
 */
export function ReportRope({
  notes,
  heading,
  most,
}: {
  notes: WeekNote[] | null;
  heading: ReactNode;
  most: number;
}) {
  const router = useRouter();
  // The cards say "2 Dec, 12:15" against the moment the page opened.
  const [now] = useState(() => Date.now());
  const lite = useSyncExternalStore(
    noSubscribe,
    () => readDashboardLite(window),
    () => false,
  );
  if (!notes || notes.length === 0) return null;
  const items: CardTip[] = notes.slice(0, most).map((n) => ({
    tipId: n.tipId,
    at: n.at,
    supporterLabel: n.who,
    note: n.note,
    grossMinor: n.grossMinor,
    // useWeekNotes reads paid tips only (status=paid).
    state: 'paid',
  }));
  return (
    <section aria-labelledby="dpr-said">
      <h2 id="dpr-said" className="dp-sech dp-rl">
        {heading}
      </h2>
      <div className="dpt dpr-rope">
        <Ropes
          items={items}
          now={now}
          lite={lite}
          onOpen={(tipId) =>
            router.push(`/dashboard/tips/${encodeURIComponent(tipId)}`)
          }
        />
      </div>
    </section>
  );
}
