import type { GiftRow as Gift, GiftStatus } from '@tipme/contracts';
import { formatNaira } from '@/lib/demo-amount';
import { giftTag } from '@/lib/redesign-giving-gifts';
import { ListRow } from '~/ui/list';
import { Money, useSpoken } from '~/ui/money';
import { Face, Tag } from '~/ui/parts';

/** Where a gift that isn't simply paid stands; null when it is. */
export const standsAt = (status: GiftStatus) => {
  const tag = giftTag(status);
  return tag && status === 'pending' ? { ...tag, text: 'Being checked' } : tag;
};

/** One gift in a list: who gave it, for what and at which branch (or where it stands), and how much. */
export function GiftRow({
  gift,
  branches,
  open,
}: {
  gift: Gift;
  branches: boolean;
  /** On an iPad: it is open beside its list. */
  open?: boolean;
}) {
  const spoken = useSpoken();
  const tag = standsAt(gift.status);
  const what = [gift.category, branches && gift.branch]
    .filter(Boolean)
    .join(', ');
  return (
    <ListRow
      before={<Face name={gift.giver === 'Guest' ? null : gift.giver} />}
      title={gift.giver}
      small={tag ? <Tag tone={tag.tone}>{tag.text}</Tag> : what}
      value={<Money minor={gift.amountMinor} />}
      strong={!tag}
      href={`/dashboard/giving/gifts/${gift.id}`}
      chev={false}
      open={open}
      label={spoken(
        [gift.giver, what, tag?.text, formatNaira(gift.amountMinor)]
          .filter(Boolean)
          .join(', '),
      )}
    />
  );
}
