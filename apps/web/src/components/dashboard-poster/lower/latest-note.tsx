import Link from 'next/link';
import { Amount } from '../hidden-amount';

/**
 * The latest note on paper (reference `.pnote`): tilted, clipped, in DM Serif, with who left it
 * and what they gave. Opens the tip.
 */
export function LatestNotePaper({
  note,
}: {
  note: { tipId: string; note: string; who: string; grossMinor: string };
}) {
  return (
    <Link
      href={`/dashboard/tips/${note.tipId}`}
      className="dp-paper dp-pnote dp-rs"
    >
      <small>Latest note</small>
      <q>{note.note}</q>
      <small>
        — {note.who} · <Amount minor={note.grossMinor} />
      </small>
    </Link>
  );
}
