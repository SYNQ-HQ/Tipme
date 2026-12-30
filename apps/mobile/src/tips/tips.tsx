import { useCallback, useState, type ReactElement } from 'react';
import { StyleSheet, View, type ListRenderItem } from 'react-native';
import type { MyTipRow } from '@tipme/contracts';
import { useTips, type TipsModel } from '@/app/dashboard/tips/use-tips';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { useOnline } from '@/components/use-online';
import { POSTER_PAGE, posterTipsPhase } from '@/lib/poster-tips';
import { groupTips, shownChips, tipsLine } from '@/lib/redesign-tips';
import { Search } from '~/ui/field';
import { Money } from '~/ui/money';
import { Bones, Card, Chips, Empty, LoadFailed } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { GAP, RADIUS, useTheme } from '~/ui/theme';
import { TipRow } from '~/ui/tip-row';
import { Txt } from '~/ui/type';
import { Said, useReturn, WhenSeen } from '~/withdraw/parts';
import { ListScreen } from './list-screen';
import { TipSheet } from './tip-sheet';

type Line =
  | { kind: 'group'; title: string; keptMinor: string | null }
  | { kind: 'tip'; tip: MyTipRow; first: boolean };
const keyOf = (line: Line) =>
  line.kind === 'tip' ? line.tip.tipId : `group ${line.title}`;

/** The Tips tab. */
export const Tips = () => (
  <WhenSeen>
    <TipsList />
  </WhenSeen>
);

/**
 * Every tip in groups by date, with search, filters and a file to keep: every read and rule is useTips(),
 * the hook the website's Tips calls too. `openTipId` is the tip a link to one opens.
 */
export function TipsList({ openTipId }: { openTipId?: string }) {
  const t = useTheme();
  const model = useTips({ limit: POSTER_PAGE });
  const online = useOnline();
  const [open, setOpen] = useState<string | null>(openTipId ?? null);
  const readAgain = () =>
    Promise.all([model.refreshAll(), model.totals.reload()]);
  useReturn(() => void readAgain());
  const phase = posterTipsPhase({
    failed: model.error === 'load' && model.items === null,
    items: model.items,
    filter: model.filter,
    searched: model.searched,
  });
  const listed = phase === 'list' || phase === 'nomatch';
  const lines: Line[] = listed
    ? groupTips(model.items ?? [], {
        now: model.now,
        complete: model.next === null,
      }).flatMap(({ title, keptMinor, tips }) => [
        { kind: 'group' as const, title, keptMinor },
        ...tips.map((tip, i) => ({
          kind: 'tip' as const,
          tip,
          first: i === 0,
        })),
      ])
    : [];
  const { now } = model;
  const renderItem: ListRenderItem<Line> = useCallback(
    ({ item }) => (
      <View style={[styles.inCard, { backgroundColor: t.card }]}>
        {item.kind === 'tip' ? (
          <TipRow
            tip={item.tip}
            now={now}
            first={item.first}
            onOpen={setOpen}
          />
        ) : (
          <View style={styles.group}>
            <Txt
              kind="small"
              weight={700}
              color={t.cardInk}
              accessibilityRole="header"
            >
              {item.title}
            </Txt>
            {item.keptMinor !== null && (
              <Txt kind="small" weight={600} color={t.cardQuiet}>
                You kept <Money minor={item.keptMinor} />
              </Txt>
            )}
          </View>
        )}
      </View>
    ),
    [now, t.card, t.cardInk, t.cardQuiet],
  );
  const header = (notices: ReactElement) => (
    <View style={styles.header}>
      <View style={styles.title}>
        <Txt kind="title" color={t.ink} accessibilityRole="header">
          Tips
        </Txt>
        {listed && (
          <Button
            small
            kind="ground"
            label={online ? 'Download' : 'Download when online'}
            disabled={!online}
            onPress={() => void model.downloadCsv()}
          />
        )}
      </View>
      {notices}
      <Said text={model.download} />
      {phase === 'failed' ? (
        <LoadFailed onRetry={model.reload} />
      ) : phase === 'loading' ? (
        <Card>
          <Bones
            label="Loading your tips"
            heights={[48, 44, 52, 52, 52, 52, 52, 52]}
          />
        </Card>
      ) : phase === 'none' ? (
        <NoTips />
      ) : (
        <>
          <Totals model={model} />
          <CardTop model={model} />
        </>
      )}
    </View>
  );
  return (
    <>
      <ListScreen
        root={openTipId === undefined}
        testID="tips"
        data={lines}
        keyOf={keyOf}
        renderItem={renderItem}
        header={header}
        footer={listed ? <CardEnd model={model} online={online} /> : null}
        onPull={readAgain}
      />
      <TipSheet
        tipId={open}
        onClose={() => setOpen(null)}
        onChanged={(tipId) => {
          // The note leaves every row at once, even if the reads after it fail.
          model.dropNote(tipId);
          void readAgain();
        }}
      />
    </>
  );
}

function NoTips() {
  const { share } = useShareLink();
  return (
    <Empty
      title="No tips yet"
      body="Share your link or put your QR where people can see it."
      action={{ label: 'Share my link', onPress: () => void share() }}
    />
  );
}

function Totals({ model }: { model: TipsModel }) {
  const t = useTheme();
  const { data, error, reload } = model.totals;
  if (data)
    return (
      <Txt weight={600} color={t.ink} testID="tips-line">
        {tipsLine(data)} You kept <Money minor={data.thisWeek.keptMinor} /> this
        week.
      </Txt>
    );
  if (error !== 'load') return null;
  return (
    <View>
      <Txt weight={600} color={t.ink}>
        Couldn’t load your tip count.
      </Txt>
      <TextButton label="Try again" onPress={() => void reload()} />
    </View>
  );
}

/** The card the rows stand on starts here, and CardEnd closes it. */
function CardTop({ model }: { model: TipsModel }) {
  const t = useTheme();
  return (
    <View style={[styles.cardTop, { backgroundColor: t.card }]}>
      {model.canSearch && (
        <Search
          label="Search names and notes"
          maxLength={100}
          autoComplete="off"
          value={model.query}
          onChangeText={model.setQuery}
        />
      )}
      <Chips
        label="Show"
        value={model.filter}
        onChange={model.setFilter}
        options={shownChips(model.totals.data, model.filter).map((chip) => ({
          id: chip.value,
          label:
            chip.count === null ? chip.label : `${chip.label} ${chip.count}`,
        }))}
      />
      {model.newTips && (
        <View accessibilityLiveRegion="polite">
          <Button
            full
            small
            kind="white"
            label="New tips. Show them"
            onPress={model.showNewTips}
          />
        </View>
      )}
      {model.error === 'refresh' && (
        <Txt color={t.cardQuiet} accessibilityLiveRegion="polite">
          Couldn’t refresh
        </Txt>
      )}
    </View>
  );
}

function CardEnd({ model, online }: { model: TipsModel; online: boolean }) {
  const t = useTheme();
  const [more, setMore] = useState(false);
  const none = (model.items ?? []).length === 0;
  return (
    <View style={[styles.cardEnd, { backgroundColor: t.card }]}>
      {none ? (
        <View style={styles.none}>
          <View accessibilityLiveRegion="polite">
            <Txt kind="lead" color={t.cardInk}>
              Nothing matches
            </Txt>
            <Txt color={t.cardQuiet}>Try another filter or search.</Txt>
          </View>
          <Button
            small
            kind="card"
            label="Show all tips"
            onPress={() => {
              model.setQuery('');
              model.setFilter('all');
            }}
          />
        </View>
      ) : (
        model.next !== null && (
          <Button
            full
            kind="card"
            label={online ? 'Load more' : 'Load more when online'}
            disabled={!online}
            busy={more}
            onPress={() => {
              setMore(true);
              void model.showMore().finally(() => setMore(false));
            }}
          />
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: GAP },
  title: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 44,
  },
  cardTop: {
    gap: 8,
    padding: 20,
    paddingBottom: 0,
    borderTopLeftRadius: RADIUS.card,
    borderTopRightRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  // The card is drawn in pieces, one a row: they overlap a little, or the ground shows between them.
  inCard: {
    marginTop: -1,
    paddingHorizontal: 20,
  },
  group: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 20,
    paddingBottom: 4,
  },
  cardEnd: {
    padding: 20,
    paddingTop: 12,
    marginTop: -1,
    borderBottomLeftRadius: RADIUS.card,
    borderBottomRightRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  none: { gap: 14, paddingVertical: 14, alignItems: 'flex-start' },
});
