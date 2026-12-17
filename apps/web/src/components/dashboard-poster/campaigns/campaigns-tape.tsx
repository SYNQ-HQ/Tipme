import type { CampaignList } from '@tipme/contracts';
import { tapeItems } from '@/lib/poster-campaigns';
import { Tape, type TapeItem } from '../tape';

/** The purple tape of places with their visit counts (reference ltape "gap" on ink). */
export function CampaignsTape({ list }: { list: CampaignList | null }) {
  if (!list) return null;
  const items: TapeItem[] = tapeItems(list).map((p) => ({
    id: p.id,
    content: (
      <>
        {p.name}
        {p.visits !== null && (
          <>
            {' '}
            <b>{p.visits}</b>
          </>
        )}
      </>
    ),
  }));
  return (
    <div className="dpc-tapegap">
      <Tape items={items} tone="black" angle={-2.2} />
    </div>
  );
}
