import {
  useGlobalSearchParams,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import { memo, useCallback, useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
  type ListRenderItem,
} from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { MyTipRow } from '@tipme/contracts';
import {
  useTips,
  type TipsFilter,
  type TipsModel,
} from '@/app/dashboard/tips/use-tips';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { POSTER_PAGE, posterTipsPhase } from '@/lib/poster-tips';
import { groupTips } from '@/lib/redesign-tips';
import { useGoes, useInList, useOpenRow } from '~/pad/beside';
import { BarSoon } from '~/ui/bar';
import { Heart } from '~/ui/heart';
import { Hold } from '~/ui/hold';
import { Icon } from '~/ui/icon';
import { Group, LongRow } from '~/ui/list';
import { Money } from '~/ui/money';
import { Bone, Empty, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { BRAND, useTheme } from '~/ui/theme';
import { TipRow } from '~/ui/tip-row';
import { Txt } from '~/ui/type';
import { useReturn, WhenSeen } from '~/withdraw/parts';
import { Chosen, chooseMenu, useTipsFile } from './choose';
import { Find } from './find';
import { Finds } from './finds';
import { ListScreen } from './list-screen';
import { useNoteActs, useNoteGone } from './note-acts';
import { SHOWS } from './shows';

type Line =
  | { kind: 'group'; title: string; keptMinor: string | null }
  | { kind: 'tip'; tip: MyTipRow; first: boolean; last: boolean };
/** Its days stay under the bar while their tips go by. */
const ANDROID = Platform.OS === 'android';
const DAY = ANDROID ? ({ kind: 'card' } as const) : ({ weight: 600 } as const);
const keyOf = (line: Line) =>
  line.kind === 'tip' ? line.tip.tipId : `group ${line.title}`;

const isFilter = (words: unknown): words is TipsFilter =>
  typeof words === 'string' && words in SHOWS;

/** The Tips tab. Its name is there from the start: given later, the phone would draw it small. */
export const Tips = () => (
  <>
    <BarSoon title="Tips" />
    <WhenSeen>
      <Finds label="Search tips" find={<Find />}>
        <TipsList />
      </Finds>
    </WhenSeen>
  </>
);

/**
 * Every tip under its date, with what was kept of them. What can be done with a note is on its row, held down
 * or swiped, and on the tip's own page. Every read and rule is useTips(), which the website's Tips calls too.
 */
export function TipsList() {
  const t = useTheme();
  const router = useRouter();
  const model = useTips({ limit: POSTER_PAGE });
  const [more, setMore] = useState(false);
  // Beside its pages on an iPad, the list is none of them: what was asked is in the address.
  const inList = useInList();
  const own = useLocalSearchParams<{ show?: string }>();
  const asked = useGlobalSearchParams<{ show?: string }>();
  const { show } = inList ? asked : own;
  // Search leads here with a choice already made; taken, it is forgotten, so it can be asked for again.
  useEffect(() => {
    if (!show) return;
    if (isFilter(show)) model.setFilter(show);
    router.setParams({ show: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it is asked
  }, [show]);
  const readAgain = () =>
    Promise.all([model.refreshAll(), model.totals.reload()]);
  useReturn(() => void readAgain());
  useNoteGone((tipId) => {
    model.dropNote(tipId);
    void readAgain();
  });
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
          last: i === tips.length - 1,
        })),
      ])
    : [];
  const { now } = model;
  const file = useTipsFile();
  // After what stands over the rows, which is counted too.
  const days = lines.flatMap((line, i) =>
    line.kind === 'group' ? [i + 1] : [],
  );
  const goes = useGoes();
  const open = useCallback(
    (tipId: string) => goes.push(`/dashboard/tips/${tipId}` as never),
    [goes],
  );
  const beside = useOpenRow(model.items?.[0]?.tipId ?? null, !listed);
  const renderItem: ListRenderItem<Line> = useCallback(
    ({ item }) =>
      item.kind === 'tip' ? (
        <Row
          {...item}
          now={now}
          onOpen={open}
          open={item.tip.tipId === beside}
        />
      ) : (
        <View style={[styles.group, ANDROID && { backgroundColor: t.ground }]}>
          <Txt {...DAY} color={t.cardQuiet} accessibilityRole="header">
            {item.title}
          </Txt>
          {item.keptMinor !== null && (
            <Txt {...DAY} color={t.cardQuiet}>
              <Money minor={item.keptMinor} />
            </Txt>
          )}
        </View>
      ),
    [now, open, beside, t.cardQuiet, t.ground],
  );
  const showMore = () => {
    if (more || model.next === null) return;
    setMore(true);
    void model.showMore().finally(() => setMore(false));
  };
  return (
    <ListScreen
      title="Tips"
      menu={listed ? chooseMenu(model) : null}
      act={listed ? file : null}
      sticky={ANDROID ? days : undefined}
      testID="tips"
      data={lines}
      keyOf={keyOf}
      renderItem={renderItem}
      onEnd={showMore}
      header={(offline) => (
        <>
          {offline}
          {phase === 'failed' ? (
            <LoadFailed onRetry={model.reload} />
          ) : phase === 'loading' ? (
            <View style={styles.waiting}>
              <Bone
                height={ANDROID ? 32 : 14}
                width={ANDROID ? '70%' : 120}
                round
              />
              <Group>
                <RowBones rows={8} faces label="Loading your tips" />
              </Group>
            </View>
          ) : phase === 'none' ? (
            <NoTips />
          ) : (
            <Above model={model} />
          )}
        </>
      )}
      footer={
        listed && model.next !== null ? (
          <Button
            full
            kind="quiet"
            label="Show more"
            busy={more}
            onPress={showMore}
          />
        ) : null
      }
      onPull={readAgain}
    />
  );
}

/** Over the rows: only what they don't say themselves. */
function Above({ model }: { model: TipsModel }) {
  const none = (model.items ?? []).length === 0;
  return (
    <>
      {model.error === 'refresh' && (
        <Notice quiet icon="info" body="This list didn’t refresh." />
      )}
      {model.newTips && (
        <View accessibilityLiveRegion="polite" style={styles.fresh}>
          <Button
            full
            kind="quiet"
            label="Show new tips"
            onPress={model.showNewTips}
          />
        </View>
      )}
      <Chosen model={model} none={none} />
      {model.filter !== 'all' && none && (
        <Empty
          title="Nothing here now"
          action={{
            label: 'Show all tips',
            onPress: () => model.setFilter('all'),
          }}
        />
      )}
    </>
  );
}

function NoTips() {
  const { share } = useShareLink();
  return (
    <Empty
      art={<Heart mood="wonder" size={150} />}
      title="No tips yet"
      body="Your first tip will show here."
      action={{ label: 'Share link', onPress: () => void share() }}
    />
  );
}

/** One row of a rounded list that is drawn a row at a time. */
const Row = memo(function Row({
  tip,
  first,
  last,
  now,
  onOpen,
  open,
}: {
  tip: MyTipRow;
  first: boolean;
  last: boolean;
  now: number;
  onOpen: (tipId: string) => void;
  open: boolean;
}) {
  const t = useTheme();
  const router = useRouter();
  const acts = useNoteActs();
  const wrong = {
    label: 'Something wrong?',
    icon: 'help' as const,
    onPress: () => router.push('/dashboard/help' as never),
  };
  const [note, report] = tip.note ? acts.menu(tip.tipId, tip.note) : [[], []];
  const row = (
    <Hold
      href={`/dashboard/tips/${tip.tipId}`}
      groups={[[...note, wrong], report].filter((group) => group.length > 0)}
    >
      <View style={{ backgroundColor: t.card }}>
        <TipRow tip={tip} now={now} onOpen={onOpen} open={open} />
      </View>
    </Hold>
  );
  return (
    <LongRow first={first} last={last} inset="face" plain={open}>
      {tip.note ? (
        <Swipeable
          friction={1}
          overshootFriction={8}
          rightThreshold={42}
          renderRightActions={(_, __, swipe) => (
            <View style={styles.behind}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Hide this note"
                style={({ pressed }) => [
                  styles.hide,
                  pressed ? { opacity: 0.7 } : null,
                ]}
                onPress={() => {
                  swipe.close();
                  acts.hide(tip.tipId);
                }}
              >
                <Icon name="eyeOff" color={BRAND.white} size={20} />
              </Pressable>
            </View>
          )}
        >
          {row}
        </Swipeable>
      ) : (
        row
      )}
    </LongRow>
  );
});

const styles = StyleSheet.create({
  group: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 12,
    ...(ANDROID
      ? { paddingTop: 14 }
      : { paddingHorizontal: 16, paddingTop: 18 }),
    paddingBottom: 8,
  },
  behind: { width: 84, alignItems: 'center', justifyContent: 'center' },
  hide: {
    width: 56,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#55555e',
  },
  waiting: { gap: 12, paddingTop: 18 },
  fresh: { marginTop: 8 },
});
