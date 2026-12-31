import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';
import type { GiftDetailWithSettlement } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { usePanel } from '@/components/dashboard/use-panel';
import { giftPath } from '@/lib/giving/dashboard-api';
import { dateTimeOf } from '@/lib/lagos-time';
import { giftSteps } from '@/lib/redesign-giving-gifts';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Money } from '~/ui/money';
import { Alone, LoadFailed, RowBones, Steps } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { FONT, Txt } from '~/ui/type';
import { inGiving, type InGiving } from './place';

const { methods, sources } = GIVING_COPY.dashboard;
const GAVE = {
  successful: 'gave',
  refunded: 'gave',
  pending: 'is giving',
  failed: 'tried to give',
} as const;

/** One gift, on a page of the tab it was opened in; `giftId` beside its list on an iPad, with none in the address. */
export const OneGift = inGiving<{ giftId?: string }>('Gift', Drawn, {
  part: 'gifts',
});

function Drawn({ organisation, ...own }: InGiving & { giftId?: string }) {
  const router = useRouter();
  const asked = useLocalSearchParams<{ giftId: string }>();
  const giftId = own.giftId ?? asked.giftId;
  const panel = usePanel<GiftDetailWithSettlement>(
    giftPath(organisation.id, giftId),
  );
  const { data: gift, error, failedStatus, reload } = panel;
  const lost = failedStatus === 404 || failedStatus === 400;
  return (
    <Screen
      title="Gift"
      small
      testID="one-gift"
      reads={gift ? [panel] : undefined}
    >
      {gift ? (
        <Detail gift={gift} name={organisation.name} />
      ) : !error ? (
        <Section>
          <RowBones rows={4} label="Loading this gift" />
        </Section>
      ) : lost ? (
        <Alone
          icon="search"
          title="We couldn’t find that gift"
          body="The link may be old, or it belongs to another organisation."
        >
          <Button
            label="See all gifts"
            style={styles.alone}
            onPress={() =>
              router.canGoBack()
                ? router.back()
                : router.replace('/dashboard/giving/gifts' as never)
            }
          />
        </Alone>
      ) : (
        <LoadFailed onRetry={reload} />
      )}
    </Screen>
  );
}

function Detail({
  gift,
  name,
}: {
  gift: GiftDetailWithSettlement;
  name: string;
}) {
  const t = useTheme();
  const { status, settlement } = gift;
  const paid = status === 'successful';
  const steps = giftSteps(gift);
  // Where a gift that was paid has got to is said by its money.
  const reached = paid ? steps[1] : undefined;
  return (
    <>
      {gift.note ? (
        <Txt kind="note" color={t.ink} style={styles.note}>
          {gift.note}
        </Txt>
      ) : null}
      <Txt color={t.cardQuiet} style={styles.who}>
        <Txt weight={600} color={t.ink}>
          {gift.giver}
        </Txt>{' '}
        {GAVE[status]} <Money minor={gift.amountMinor} />
      </Txt>
      {!paid && (
        <Section>
          <Steps
            steps={steps.map((step) =>
              status === 'pending' ? { ...step, label: 'Being checked' } : step,
            )}
          />
        </Section>
      )}
      {paid && settlement && (
        <Section>
          {[
            <ValueRow key="fee" label="Fee">
              <Money minor={settlement.feeMinor} />
            </ValueRow>,
            <ListRow
              key="to"
              title={`To ${name}`}
              value={<Money minor={settlement.organisationMinor} />}
              strong
            />,
            reached && (
              <ListRow
                key="reached"
                title={reached.label}
                value={reached.small || undefined}
              />
            ),
          ].filter(Boolean)}
        </Section>
      )}
      <Section>
        {[
          <ValueRow key="for" label="For">
            {gift.category}
          </ValueRow>,
          gift.purposeNote && (
            <ListRow key="note" title="They said" small={gift.purposeNote} />
          ),
          gift.branch && (
            <ValueRow key="branch" label="Branch">
              {gift.branch}
            </ValueRow>
          ),
          <ValueRow key="when" label="When">
            {dateTimeOf(gift.createdAt)}
          </ValueRow>,
          gift.contactVisible && (
            <ValueRow key="email" label="Email">
              {gift.contact ?? 'Not shared'}
            </ValueRow>
          ),
          gift.method && (
            <ValueRow key="method" label="Paid by">
              {methods[gift.method]}
            </ValueRow>
          ),
          <ValueRow key="from" label="Came from">
            {sources[gift.source]}
          </ValueRow>,
          <ValueRow key="reference" label="Reference">
            {gift.reference}
          </ValueRow>,
        ].filter(Boolean)}
      </Section>
      {(paid || status === 'refunded') && (
        <Section>
          <ListRow
            title="Receipt"
            href={`/dashboard/giving/gifts/${gift.id}/receipt`}
          />
        </Section>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  note: {
    fontFamily: FONT[600],
    letterSpacing: -0.78,
    marginHorizontal: 4,
    marginBottom: 4,
  },
  who: { marginHorizontal: 4, marginBottom: 10 },
  alone: { alignSelf: 'center' },
});
