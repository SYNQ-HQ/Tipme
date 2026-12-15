import { qrTape } from '@/lib/poster-qr';
import { Tape, type TapeItem } from '../tape';

/** The black tape under the head: "Scan to tip · @handle · No app · No account · Two taps". */
export function QrTape({ handle }: { handle: string }) {
  const items: TapeItem[] = qrTape(handle).map((fact) => ({
    id: fact.id,
    content: fact.bold ? <b>{fact.text}</b> : fact.text,
  }));
  return (
    <div className="dpq-tapegap">
      <Tape items={items} tone="black" angle={-2.2} />
    </div>
  );
}
