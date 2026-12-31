import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { arrangeBanks, type DirectoryBank } from '@/lib/bank-directory';
import { matchCountText, searchBanks } from '@/lib/bank-search';
import { bankListSlot, type PayoutBanksState } from '@/lib/payout-banks';
import { Icon } from '~/ui/icon';
import { ListRow, LongRow, Section } from '~/ui/list';
import { LoadFailed, RowBones } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { StepTop } from '~/ui/step-top';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

const MORE = { code: '', name: 'More banks' } as const;

/** Every bank, A to Z, the one chosen ticked. The field to search it with is the page's own. */
export function BankList({
  list,
  onRetry,
  words,
  value,
  onPick,
}: {
  list: PayoutBanksState;
  onRetry: () => void;
  /** What is being searched for. */
  words: string;
  value: string;
  onPick: (bank: DirectoryBank) => void;
}) {
  const t = useTheme();
  const slot = bankListSlot(list);
  const banks = slot.kind === 'list' ? slot.banks : null;
  const directory = useMemo(() => arrangeBanks(banks ?? []), [banks]);
  const [all, setAll] = useState(false);
  const found = useMemo(
    () => searchBanks(directory, words),
    [directory, words],
  );
  if (slot.kind !== 'list')
    return (
      <Screen>
        {slot.kind === 'loading' ? (
          <Section>
            <RowBones rows={8} label="Loading the list of banks" />
          </Section>
        ) : (
          <LoadFailed onRetry={async () => onRetry()} />
        )}
      </Screen>
    );
  const rows: readonly (DirectoryBank | typeof MORE)[] = found
    ? found.map(({ bank }) => bank)
    : all || directory.more.length === 0
      ? [...directory.all, ...directory.more]
      : [...directory.all, MORE];
  return (
    <View testID="page" style={[styles.fill, { backgroundColor: t.ground }]}>
      <StatusBar style="auto" />
      <StepTop />
      <FlatList
        testID="banks"
        data={rows}
        keyExtractor={(bank) => bank.code || 'more'}
        initialNumToRender={16}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.page}
        ListEmptyComponent={
          <Txt color={t.cardQuiet} center accessibilityLiveRegion="polite">
            {matchCountText(0, words)}
          </Txt>
        }
        renderItem={({ item, index }) => (
          <LongRow first={index === 0} last={index === rows.length - 1}>
            {'badge' in item ? (
              <ListRow
                title={item.name}
                onPress={() => onPick(item)}
                selected={item.code === value}
                end={
                  item.code === value && (
                    <Icon name="check" color={t.link} size={17} width={3} />
                  )
                }
              />
            ) : (
              <ListRow
                title={item.name}
                ink="link"
                onPress={() => setAll(true)}
              />
            )}
          </LongRow>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32 },
});
