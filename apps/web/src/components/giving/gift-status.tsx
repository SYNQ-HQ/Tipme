import type { GiftRow } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Stamp } from '@tipme/ui';

// The status is a word, never only a tone; a successful gift needs no stamp.
const TONE = { pending: 'wait', failed: 'bad', refunded: 'wait' } as const;

/** A gift's status as the organisation's admins read it (Task 11). */
export function GiftStatusWord({ status }: { status: GiftRow['status'] }) {
  const words = GIVING_COPY.dashboard.status;
  if (status === 'successful') return <>{words.successful}</>;
  return <Stamp tone={TONE[status]}>{words[status]}</Stamp>;
}
