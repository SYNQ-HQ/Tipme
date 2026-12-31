import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import type { PayoutBank } from '@tipme/contracts';
import {
  arrangeBanks,
  type BankBadge,
  type DirectoryBank,
} from '@/lib/bank-directory';
import { matchCountText, searchBanks, type BankMatch } from '@/lib/bank-search';
import { bankListSlot, type PayoutBanksState } from '@/lib/payout-banks';
import { Field } from '~/ui/field';
import { Icon } from '~/ui/icon';
import { Problem } from '~/ui/parts';
import { Button, Press } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { RADIUS, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Quiet } from './parts';

const MORE = 'More banks: microfinance and mortgage';

/** The Bank field: the list while it is read, couldn't be, or can be chosen from. */
export function BankField({
  list,
  onRetry,
  ...rest
}: {
  list: PayoutBanksState;
  onRetry?: () => void;
  /** The chosen bank code, '' for none. */
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
  problem?: string;
}) {
  const slot = bankListSlot(list);
  if (slot.kind === 'list') return <BankPicker banks={slot.banks} {...rest} />;
  if (slot.kind === 'loading') return <Quiet>Loading the list of banks…</Quiet>;
  return (
    <View style={styles.field}>
      <Quiet>We couldn’t load the list of banks.</Quiet>
      <Button
        small
        kind="quiet"
        label="Try again"
        busy={slot.retrying}
        onPress={() => onRetry?.()}
      />
    </View>
  );
}

function BankPicker({
  banks,
  value,
  onChange,
  disabled = false,
  problem,
}: {
  banks: readonly PayoutBank[];
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
  problem?: string;
}) {
  const t = useTheme();
  const directory = useMemo(() => arrangeBanks(banks), [banks]);
  const chosen = useMemo(
    () =>
      [...directory.all, ...directory.more].find(({ code }) => code === value),
    [directory, value],
  );
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const results = useMemo(
    () => searchBanks(directory, query),
    [directory, query],
  );
  const count = results ? matchCountText(results.length, query) : '';
  // Once typing has paused, so a screen reader isn't talked over.
  useEffect(() => {
    if (!count) return;
    const timer = setTimeout(
      () => AccessibilityInfo.announceForAccessibility(count),
      300,
    );
    return () => clearTimeout(timer);
  }, [count]);

  const close = () => setOpen(false);
  const pick = (bank: DirectoryBank) => {
    onChange(bank.code);
    close();
  };
  const line = (bank: DirectoryBank, marks: BankMatch['marks'] = []) => (
    <BankLine
      key={bank.code}
      bank={bank}
      marks={marks}
      chosen={bank.code === value}
      onPress={() => pick(bank)}
    />
  );
  return (
    <View style={styles.field}>
      <Txt kind="small" weight={600} color={t.sheetInk}>
        Bank
      </Txt>
      <Press
        accessibilityLabel={`Bank, ${chosen?.name ?? 'Search your bank'}`}
        accessibilityHint={problem}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => {
          setQuery('');
          setOpen(true);
        }}
        style={[
          styles.box,
          {
            borderColor: problem
              ? t.look === 'dark'
                ? '#ff9b93'
                : '#b3261e'
              : '#8b8596',
            backgroundColor: t.look === 'dark' ? '#0b0b0b' : '#ffffff',
          },
        ]}
      >
        {chosen && <Badge badge={chosen.badge} />}
        <Txt
          weight={600}
          color={chosen ? t.sheetInk : t.sheetQuiet}
          style={styles.name}
        >
          {chosen?.name ?? 'Search your bank'}
        </Txt>
        <View style={styles.down}>
          <Icon name="chev" color={t.sheetInk} size={17} />
        </View>
      </Press>
      <Problem>{problem}</Problem>
      <Sheet open={open} onClose={close} title="Choose your bank">
        <Field
          label="Search your bank"
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          autoCapitalize="words"
          autoComplete="off"
          returnKeyType="search"
        />
        {results ? (
          results.length > 0 ? (
            <View style={styles.group}>
              {results.map(({ bank, marks }) => line(bank, marks))}
            </View>
          ) : (
            <Quiet>{count}</Quiet>
          )
        ) : (
          <>
            {directory.popular.length > 0 && (
              <Group title="Popular">
                <View style={styles.keys}>
                  {directory.popular.map((bank) => (
                    <Press
                      key={bank.code}
                      accessibilityLabel={bank.popularLabel ?? bank.name}
                      accessibilityState={{ selected: bank.code === value }}
                      onPress={() => pick(bank)}
                      style={[
                        styles.key,
                        { backgroundColor: t.sheetTile },
                        bank.code === value && { borderColor: t.sheetInk },
                      ]}
                    >
                      <Badge badge={bank.badge} />
                      <Txt kind="tiny" weight={700} color={t.sheetInk} center>
                        {bank.popularLabel}
                      </Txt>
                    </Press>
                  ))}
                </View>
              </Group>
            )}
            <Group title="All banks, A to Z">
              {directory.all.map((bank) => line(bank))}
            </Group>
            {directory.more.length > 0 &&
              (moreOpen ? (
                <Group title={MORE}>
                  {directory.more.map((bank) => line(bank))}
                </Group>
              ) : (
                <Press
                  give={0.99}
                  accessibilityLabel={MORE}
                  accessibilityState={{ expanded: false }}
                  onPress={() => setMoreOpen(true)}
                  style={styles.line}
                >
                  <Txt weight={700} color={t.sheetInk} style={styles.name}>
                    {MORE}
                  </Txt>
                  <View style={styles.down}>
                    <Icon name="chev" color={t.sheetInk} size={17} />
                  </View>
                </Press>
              ))}
          </>
        )}
      </Sheet>
    </View>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.group}>
      <Txt
        kind="label"
        weight={700}
        color={t.sheetQuiet}
        accessibilityRole="header"
      >
        {title}
      </Txt>
      {children}
    </View>
  );
}

/** One bank, with the letters that matched underlined. */
function BankLine({
  bank,
  marks,
  chosen,
  onPress,
}: {
  bank: DirectoryBank;
  marks: BankMatch['marks'];
  chosen: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const ends = [...marks.flat(), bank.name.length];
  return (
    <Press
      give={0.99}
      accessibilityLabel={bank.name}
      accessibilityState={{ selected: chosen }}
      onPress={onPress}
      style={styles.line}
    >
      <Badge badge={bank.badge} />
      <Txt weight={600} color={t.sheetInk} style={styles.name}>
        {ends.map((end, i) => (
          // The odd pieces are the matched ones.
          <Txt
            key={end + i}
            weight={600}
            style={i % 2 ? styles.marked : undefined}
          >
            {bank.name.slice(ends[i - 1] ?? 0, end)}
          </Txt>
        ))}
      </Txt>
      {chosen && <Icon name="check" color={t.sheetInk} size={18} />}
    </Press>
  );
}

function Badge({ badge }: { badge: BankBadge }) {
  const t = useTheme();
  return (
    <View
      style={[styles.badge, { backgroundColor: badge.tone ?? t.sheetTile }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Txt
        kind="label"
        weight={800}
        color={badge.ink ?? t.sheetInk}
        maxFontSizeMultiplier={1}
      >
        {badge.initials}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginTop: 16, gap: 6 },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    paddingVertical: 8,
    paddingHorizontal: 15,
    borderWidth: 1.5,
    borderRadius: RADIUS.field,
  },
  name: { flex: 1 },
  down: { transform: [{ rotate: '90deg' }] },
  group: { marginTop: 16, gap: 4 },
  keys: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  key: {
    minWidth: 96,
    minHeight: 78,
    padding: 10,
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.field,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: TAP + 8,
    paddingVertical: 6,
  },
  marked: { textDecorationLine: 'underline' },
  badge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
