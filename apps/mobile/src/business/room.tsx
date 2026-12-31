import type { BusinessDetail } from '@tipme/contracts';
import { useBusinessProRead } from '@/components/business/use-business-pro-read';
import { keptLine, limitCopy } from '@/lib/business/pro-plan';
import { Alone, Bone } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';

/** The plan has no room for one more, and what can still be done. The app doesn't sell more room. */
export function NoRoom({
  kind,
  business,
  keptEmail,
  onManager,
}: {
  kind: 'staff' | 'place';
  business: BusinessDetail;
  /** The address typed, only when this visit did keep it. */
  keptEmail?: string;
  /** A manager or an owner takes no staff spot. */
  onManager?: () => void;
}) {
  const read = useBusinessProRead(business.id);
  if (!business.usage) return null;
  // No price: there is nothing to buy here.
  const pro = read && { ...read, price: null };
  const copy = limitCopy({
    kind,
    owner: business.you.role === 'owner',
    usage: business.usage,
    pro: pro ?? null,
    places: business.locations
      .filter((place) => !place.closed)
      .map((place) => place.name),
    free: business.freeLimits,
  });
  return (
    <Screen
      title={kind === 'place' ? 'New place' : 'Invite'}
      small
      middle
      testID="business-no-room"
    >
      {/* Held back until the plan is read, so the sentence never changes under a reader. */}
      {read === undefined ? (
        <Bone height={120} />
      ) : (
        <Alone
          icon={kind === 'place' ? 'shop' : 'person'}
          title={copy.title}
          body={[copy.body, keptEmail && keptLine(keptEmail, copy.act, pro)]
            .filter(Boolean)
            .join(' ')}
        >
          {onManager && (
            <Button
              kind="purple"
              label="Invite a manager or owner"
              onPress={onManager}
            />
          )}
        </Alone>
      )}
    </Screen>
  );
}
