import { useRouter } from 'expo-router';
import { useCallback, useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import type { CampaignList } from '@tipme/contracts';
import { useTips, type TipsFilter } from '@/app/dashboard/tips/use-tips';
import { usePanel } from '@/components/dashboard/use-panel';
import { POSTER_PAGE, tipCountWord } from '@/lib/poster-tips';
import { useGoes, useInList, useOpenRow } from '~/pad/beside';
import { BarSoon } from '~/ui/bar';
import { Leaves } from '~/ui/leaves';
import { Group, ListRow, Section } from '~/ui/list';
import { Alone, LoadFailed, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { TipRow } from '~/ui/tip-row';
import { Txt } from '~/ui/type';
import { WhenSeen } from '~/withdraw/parts';
import { useNoteGone } from './note-acts';

/**
 * The Search tab: an iPhone opens its bar into a field at the bottom, where a thumb is. On an iPad the field is
 * at the top of the list, and what is found opens beside it. On Android it opens from the list's bar (finds.tsx).
 */
export const Find = () => (
  <>
    <BarSoon title="Search" small={useInList()} />
    <WhenSeen>
      <FindTips />
    </WhenSeen>
  </>
);

function FindTips() {
  const t = useTheme();
  const goes = useGoes();
  const model = useTips({ limit: POSTER_PAGE });
  useNoteGone((tipId) => {
    model.dropNote(tipId);
    void model.refreshAll();
  });
  const open = useCallback(
    (tipId: string) => goes.push(`/dashboard/tips/${tipId}` as never),
    [goes],
  );
  const inList = useInList();
  const beside = useOpenRow(null, false);
  const typed = model.query.trim();
  // The answer on screen is to `searched`: while the two differ, a newer one is on its way.
  const found = typed && typed === model.searched ? model.items : null;
  return (
    <Screen
      title="Search"
      small={inList}
      testID="find"
      search={{
        placeholder: 'Names and notes',
        onChange: model.setQuery,
        whole: true,
      }}
    >
      {!typed ? (
        <Starts model={model} />
      ) : model.error === 'load' && !model.items ? (
        <LoadFailed onRetry={model.reload} />
      ) : !found ? (
        <Group>
          <RowBones rows={4} faces label="Looking" />
        </Group>
      ) : found.length === 0 ? (
        // At the top, not in the middle: the keyboard is up.
        <View>
          <Alone
            icon="search"
            title={`No tips for “${typed}”`}
            body="Try a name, or a word from a note."
          />
        </View>
      ) : (
        <View accessibilityLiveRegion="polite" style={styles.found}>
          <Txt kind="small" color={t.cardQuiet} style={styles.count}>
            {model.next === null
              ? `${found.length} ${tipCountWord(found.length)}`
              : `The newest ${found.length}`}
          </Txt>
          <Group inset="face">
            {found.map((tip) => (
              <TipRow
                key={tip.tipId}
                tip={tip}
                now={model.now}
                onOpen={open}
                look={typed}
                open={tip.tipId === beside}
              />
            ))}
          </Group>
          {model.next !== null && (
            <Button
              full
              kind="quiet"
              label="Show more"
              onPress={() => void model.showMore()}
            />
          )}
        </View>
      )}
    </Screen>
  );
}

/** Before a word is typed: places people look, each with how many it has. */
function Starts({ model }: { model: ReturnType<typeof useTips> }) {
  const router = useRouter();
  const leave = useContext(Leaves);
  const campaigns = usePanel<CampaignList>('/v1/me/campaigns');
  const totals = model.totals.data;
  const show = (filter: TipsFilter) => {
    leave?.();
    router.navigate(`/dashboard/tips?show=${filter}` as never);
  };
  // Their counts are a part of Pro: without them, there is nothing to say here.
  const busy = (campaigns.data?.campaigns ?? [])
    .map((one) => ({ ...one, tips: one.tips ?? 0 }))
    .filter((one) => one.tips > 0)
    .sort((a, b) => b.tips - a.tips)
    .slice(0, 3);
  return (
    <Section name="Look through">
      <ListRow
        title="Tips with a note"
        value={totals && String(totals.withNoteCount)}
        chev
        onPress={() => show('notes')}
      />
      <ListRow
        title="Anonymous tips"
        value={totals && String(totals.anonymousCount)}
        chev
        onPress={() => show('anonymous')}
      />
      {busy.map((one) => (
        <ListRow
          key={one.id}
          title={one.name}
          small="Campaign, last 30 days"
          value={String(one.tips)}
          href={`/dashboard/campaigns/${one.id}`}
        />
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  found: { gap: 10 },
  count: { marginHorizontal: 4 },
});
