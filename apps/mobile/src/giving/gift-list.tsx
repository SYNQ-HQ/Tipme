import { memo, useMemo, useState } from 'react';
import { StyleSheet, View, type ListRenderItem } from 'react-native';
import type { GiftRow as Gift } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { givingMay } from '@tipme/domain';
import { useOnline } from '@/components/use-online';
import { giftsPath } from '@/lib/giving/dashboard-api';
import { groupGifts, type GiftFilters } from '@/lib/redesign-giving-gifts';
import { useOpenRow } from '~/pad/beside';
import { FirstOf } from '~/pad/two';
import { Finds } from '~/tips/finds';
import { ListScreen } from '~/tips/list-screen';
import { BarSoon, type BarAct } from '~/ui/bar';
import { Group } from '~/ui/list';
import type { BarMenu } from '~/ui/menu';
import { Alone, Bone, Empty, LoadFailed, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { RADIUS, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { useReturn, WhenSeen } from '~/withdraw/parts';
import { seesBranches } from './branch-rule';
import { DateRows } from './date-rows';
import { FindGifts } from './find';
import { OneGift } from './gift-page';
import { GiftRow } from './gift-row';
import { useLagosToday } from './lagos-day';
import { inGiving, type InGiving } from './place';
import { sharePage } from './share';
import { stretchOf } from './stretch';
import {
  downloadGifts,
  NO_FILTERS,
  useGiftLists,
  useGiftPages,
} from './use-gifts';

type Line =
  | { kind: 'day'; title: string }
  | { kind: 'gift'; gift: Gift; first: boolean; last: boolean };
const keyOf = (line: Line) =>
  line.kind === 'gift' ? line.gift.id : `day ${line.title}`;

const STANDS = [
  ['pending', 'Not confirmed'],
  ['failed', 'Didn’t go through'],
  ['refunded', 'Refunded'],
] as const;

export const GIFTS = '/dashboard/giving/gifts';
const List = inGiving('Gifts', Drawn, { part: 'gifts', small: false, rows: 6 });
/** The Gifts tab. Its name is there from the start: given later, the phone would draw it small. */
export const Gifts = () => (
  <>
    <BarSoon title="Gifts" />
    <WhenSeen>
      <Finds label="Search gifts" find={<FindGifts />}>
        <List />
      </Finds>
    </WhenSeen>
  </>
);
/** On an iPad, where the list keeps its place, the newest of them open beside it. */
export const GiftsBeside = () => (
  <FirstOf
    list={<Gifts />}
    draw={(giftId) => <OneGift key={giftId} giftId={giftId} />}
  />
);

function Drawn(here: InGiving) {
  const { organisation } = here;
  const online = useOnline();
  const today = useLagosToday();
  const branches = seesBranches(organisation);
  const lists = useGiftLists(organisation.id, branches);
  const [filters, setFilters] = useState<GiftFilters>(NO_FILTERS);
  const [preparing, setPreparing] = useState(false);
  const set = (change: Partial<GiftFilters>) =>
    setFilters({ ...filters, ...change });
  const on = Object.values(filters).some(Boolean);
  const menu: BarMenu = {
    label: 'Filter',
    icon: 'filter',
    active: on,
    groups: [
      [{ id: '', name: 'Everything' }, ...lists.categories].map(
        ({ id, name }) => ({
          label: name,
          on: filters.categoryId === id,
          onPress: () => set({ categoryId: id }),
        }),
      ),
      branches
        ? [{ id: '', name: 'Every branch' }, ...lists.branches].map(
            ({ id, name }) => ({
              label: name,
              on: filters.branchId === id,
              onPress: () => set({ branchId: id }),
            }),
          )
        : [],
      // Chosen again, it is let go.
      STANDS.map(([status, label]) => ({
        label,
        on: filters.status === status,
        onPress: () => set({ status: filters.status === status ? '' : status }),
      })),
      [
        {
          label: 'Dates',
          on: filters.from !== '',
          onPress: () =>
            set(
              filters.from
                ? { from: '', to: '' }
                : stretchOf('month', 0, today),
            ),
        },
      ],
    ].filter((group) => group.length > 0),
  };
  const download = async () => {
    setPreparing(true);
    const made = await downloadGifts(organisation.id, filters);
    setPreparing(false);
    if (!made) say(GIVING_COPY.dashboard.transactions.downloadFailed);
  };
  const path = giftsPath(organisation.id, filters);
  return (
    <Pages
      // Its own reads for its own filters: never the last ones' gifts under these.
      key={path}
      path={path}
      here={here}
      filters={filters}
      today={today}
      menu={menu}
      act={
        givingMay(organisation.role, 'export')
          ? {
              label: 'Download',
              icon: 'box',
              disabled: !online || preparing,
              onPress: () => void download(),
            }
          : null
      }
      onDates={set}
      onClear={on ? () => setFilters(NO_FILTERS) : undefined}
    />
  );
}

function Pages({
  path,
  here: { organisation },
  filters,
  today,
  menu,
  act,
  onDates,
  onClear,
}: {
  path: string;
  here: InGiving;
  filters: GiftFilters;
  today: string;
  menu: BarMenu;
  act: BarAct | null;
  onDates: (dates: { from: string; to: string }) => void;
  /** While something is filtered. */
  onClear?: () => void;
}) {
  const t = useTheme();
  const branches = seesBranches(organisation);
  const { rows, error, reload, more, showMore, busy, failed } = useGiftPages(
    path,
    (cursor) => giftsPath(organisation.id, { ...filters, cursor }),
  );
  useReturn(() => {
    // Not once someone has read on: the list would jump back to its start.
    if ((rows?.length ?? 0) <= 50) void reload();
  });
  const lines = useMemo(
    (): Line[] =>
      groupGifts(rows ?? [], today).flatMap(({ title, gifts }) => [
        { kind: 'day' as const, title },
        ...gifts.map((gift, i) => ({
          kind: 'gift' as const,
          gift,
          first: i === 0,
          last: i === gifts.length - 1,
        })),
      ]),
    [rows, today],
  );
  const beside = useOpenRow(rows?.[0]?.id ?? null, !rows?.length);
  const renderItem: ListRenderItem<Line> = ({ item }) =>
    item.kind === 'gift' ? (
      <Row {...item} branches={branches} open={item.gift.id === beside} />
    ) : (
      <Txt
        weight={600}
        color={t.cardQuiet}
        accessibilityRole="header"
        style={styles.day}
      >
        {item.title}
      </Txt>
    );
  const none = rows?.length === 0;
  return (
    <ListScreen
      title="Gifts"
      menu={none && !onClear ? null : menu}
      act={none ? null : act}
      testID="giving-gifts"
      data={lines}
      keyOf={keyOf}
      renderItem={renderItem}
      onEnd={() => {
        if (!failed) void showMore();
      }}
      header={(offline) => (
        <>
          {offline}
          {filters.from !== '' && (
            <DateRows
              from={filters.from}
              to={filters.to}
              today={today}
              onChange={onDates}
            />
          )}
          {!rows ? (
            error ? (
              <LoadFailed onRetry={reload} />
            ) : (
              <View style={styles.waiting}>
                <Bone height={14} width={120} round />
                <Group>
                  <RowBones rows={8} faces label="Loading gifts" />
                </Group>
              </View>
            )
          ) : none ? (
            onClear ? (
              <Empty
                title="No gifts match"
                action={{ label: 'Show all gifts', onPress: onClear }}
              />
            ) : (
              <Alone
                icon="tips"
                title="No gifts yet"
                body="Gifts show here as they arrive."
              >
                {/* Not before TipMe has checked it: there is no page to share yet. */}
                {organisation.status === 'verified' && (
                  <View style={styles.wide}>
                    <Button
                      label="Share page"
                      kind="purple"
                      onPress={() => void sharePage(organisation)}
                    />
                  </View>
                )}
              </Alone>
            )
          ) : null}
        </>
      )}
      footer={
        more ? (
          <View style={styles.more}>
            {failed && (
              <Txt
                kind="small"
                color={t.cardQuiet}
                center
                accessibilityLiveRegion="assertive"
              >
                The rest didn’t load.
              </Txt>
            )}
            <Button
              full
              kind="quiet"
              label={failed ? 'Try again' : 'Show more'}
              busy={busy}
              onPress={() => void showMore()}
            />
          </View>
        ) : null
      }
      onPull={reload}
    />
  );
}

/** One row of a rounded list that is drawn a row at a time. */
const Row = memo(function Row({
  gift,
  first,
  last,
  branches,
  open,
}: {
  gift: Gift;
  first: boolean;
  last: boolean;
  branches: boolean;
  open: boolean;
}) {
  const t = useTheme();
  return (
    <View
      style={[
        styles.line,
        { backgroundColor: t.card },
        first ? styles.first : null,
        last ? styles.last : null,
      ]}
    >
      <GiftRow gift={gift} branches={branches} open={open} />
      {!first && (
        <View
          pointerEvents="none"
          style={[styles.hair, { backgroundColor: t.cardLine }]}
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  day: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 8 },
  line: { overflow: 'hidden', borderCurve: 'continuous' },
  first: {
    borderTopLeftRadius: RADIUS.card,
    borderTopRightRadius: RADIUS.card,
  },
  last: {
    borderBottomLeftRadius: RADIUS.card,
    borderBottomRightRadius: RADIUS.card,
  },
  hair: {
    position: 'absolute',
    top: 0,
    left: 68,
    right: 16,
    height: StyleSheet.hairlineWidth,
  },
  waiting: { gap: 12, paddingTop: 18 },
  wide: { alignItems: 'center' },
  more: { gap: 8, marginTop: 14 },
});
