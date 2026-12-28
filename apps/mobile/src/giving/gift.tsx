import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  GiftDetailWithSettlement,
  GiftRow,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce } from '@tipme/domain';
import { usePanel } from '@/components/dashboard/use-panel';
import { giftPath, givingHref } from '@/lib/giving/dashboard-api';
import { giftSteps, giftTag } from '@/lib/redesign-giving-gifts';
import { Money } from '~/ui/money';
import { Bones, Pair, Problem, Row, Steps, Tag } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Big, Said, SheetActs, Soft } from './parts';

const { methods, sources } = GIVING_COPY.dashboard;

/** Whether this person sees more than one branch's gifts. */
export const seesBranches = (organisation: GivingOrganisationDetail) =>
  branchesInForce(organisation) && organisation.role !== 'branch_admin';

/** One gift in a list: what it was for, who gave it, where and when, and how much. */
export function GiftLine({
  gift,
  when,
  branches,
  onOpen,
  first,
}: {
  gift: GiftRow;
  when: string;
  /** Whether to say which branch: not to someone who only has one. */
  branches: boolean;
  onOpen: (giftId: string) => void;
  first?: boolean;
}) {
  const t = useTheme();
  const tag = giftTag(gift.status);
  return (
    <Row
      first={first}
      testID={`gift-${gift.id}`}
      title={gift.category}
      small={[gift.giver, branches && gift.branch, when]
        .filter(Boolean)
        .join(', ')}
      onPress={() => onOpen(gift.id)}
      end={
        <View style={styles.end}>
          <Txt weight={700} color={tag ? t.cardQuiet : t.cardInk}>
            <Money minor={gift.amountMinor} />
          </Txt>
          {tag && <Tag tone={tag.tone}>{tag.text}</Tag>}
        </View>
      }
    />
  );
}

/** Which gift's sheet is open. The last one stays while the sheet slides away. */
export function useOpenGift(first?: string) {
  const [gift, setGift] = useState({ id: first, open: first !== undefined });
  return {
    ...gift,
    show: (id: string) => setGift({ id, open: true }),
    close: () => setGift(({ id }) => ({ id, open: false })),
  };
}

/** One gift: who gave it, for what, and how far its money got. */
export function GiftSheet({
  organisation,
  gift,
}: {
  organisation: GivingOrganisationDetail;
  gift: ReturnType<typeof useOpenGift>;
}) {
  return gift.id ? (
    <Opened
      key={gift.id}
      organisation={organisation}
      giftId={gift.id}
      open={gift.open}
      onClose={gift.close}
    />
  ) : null;
}

function Opened({
  organisation,
  giftId,
  open,
  onClose,
}: {
  organisation: GivingOrganisationDetail;
  giftId: string;
  open: boolean;
  onClose: () => void;
}) {
  const [again, setAgain] = useState(false);
  const {
    data: gift,
    error,
    failedStatus,
    reload,
  } = usePanel<GiftDetailWithSettlement>(giftPath(organisation.id, giftId));
  const gone = error && (failedStatus === 404 || failedStatus === 400);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      testID="gift-sheet"
      title={
        gift
          ? gift.category
          : gone
            ? 'We couldn’t find that gift'
            : error
              ? 'That didn’t load.'
              : 'One gift'
      }
    >
      {gift ? (
        <Detail organisation={organisation} gift={gift} onClose={onClose} />
      ) : gone ? (
        <>
          <Soft>
            The link may be old, or it belongs to another organisation.
          </Soft>
          <SheetActs>
            <Button label="See all gifts" full onPress={onClose} />
          </SheetActs>
        </>
      ) : error ? (
        <>
          <Problem>Check your connection and try again.</Problem>
          <SheetActs>
            <Button
              label="Try again"
              full
              busy={again}
              onPress={() => {
                setAgain(true);
                void reload().finally(() => setAgain(false));
              }}
            />
          </SheetActs>
        </>
      ) : (
        <Bones
          heights={[54, 44, 44, 44, 44]}
          label="Loading this gift"
          on="sheet"
        />
      )}
    </Sheet>
  );
}

function Detail({
  organisation: { id, name },
  gift,
  onClose,
}: {
  organisation: GivingOrganisationDetail;
  gift: GiftDetailWithSettlement;
  onClose: () => void;
}) {
  const tag = giftTag(gift.status);
  const paid = gift.status === 'successful';
  const facts: [label: string, value: React.ReactNode][] = [
    ['From', gift.giver],
    ...(gift.branch ? [['Branch', gift.branch] as [string, string]] : []),
    ...(gift.purposeNote
      ? [['For', gift.purposeNote] as [string, string]]
      : []),
    ...(gift.contactVisible
      ? [['Email', gift.contact ?? 'They didn’t share one'] as [string, string]]
      : []),
    ...(gift.method
      ? [['Paid with', methods[gift.method]] as [string, string]]
      : []),
    ['Came from', sources[gift.source]],
    ['Reference', gift.reference],
  ];
  return (
    <>
      {tag && (
        <View style={styles.tag}>
          <Tag tone={tag.tone} on="sheet">
            {tag.text}
          </Tag>
        </View>
      )}
      <Big on="sheet">
        <Money minor={gift.amountMinor} />
      </Big>
      {gift.note && <Said>{gift.note}</Said>}
      <View style={styles.facts}>
        {facts.map(([label, value], i) => (
          <Pair key={label} label={label} first={i === 0}>
            {value}
          </Pair>
        ))}
        {paid && gift.settlement && (
          <>
            <Pair label="TipMe’s fee">
              <Money minor={gift.settlement.feeMinor} />
            </Pair>
            <Pair label={`To ${name}`}>
              <Money minor={gift.settlement.organisationMinor} />
            </Pair>
          </>
        )}
      </View>
      <Steps steps={giftSteps(gift)} />
      {(paid || gift.status === 'refunded') && (
        <SheetActs>
          <Button
            label="Get the receipt"
            full
            href={givingHref.receipt(id, gift.id)}
            onPress={onClose}
          />
        </SheetActs>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  end: { alignItems: 'flex-end', gap: 4 },
  tag: { alignSelf: 'flex-start', marginBottom: 6 },
  facts: { marginTop: 12, marginBottom: 12 },
});
