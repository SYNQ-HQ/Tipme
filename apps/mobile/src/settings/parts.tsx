import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatNaira } from '@/lib/demo-amount';
import { Row, useInk } from '~/ui/parts';
import { Press, TextButton } from '~/ui/press';
import { RADIUS, useTheme } from '~/ui/theme';
import { moneyFace, Txt, useAround } from '~/ui/type';

// The small pieces Settings is made of (settings-parts.tsx on the website).

/** Quieter words on a white panel or sheet. */
export function Soft({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Txt kind="small" color={t.sheetQuiet} style={styles.soft}>
      {children}
    </Txt>
  );
}
export function Lead({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Txt kind="lead" color={t.sheetInk} style={styles.soft}>
      {children}
    </Txt>
  );
}
/** A heading inside a sheet. */
export function Under({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Txt
      kind="strong"
      color={t.sheetInk}
      accessibilityRole="header"
      style={styles.under}
    >
      {children}
    </Txt>
  );
}
/** What there is to press, one under the other. */
export const Acts = ({ children }: { children: ReactNode }) => (
  <View style={styles.acts}>{children}</View>
);

/** Where an automatic start lands: the closest to this (lib/tip-amounts.ts says the same in words). */
export const AROUND = formatNaira('200000');

/** A price or a tip amount: never the person's own money, so the eye on Home does not hide it. */
export const Price = ({ minor }: { minor: string }) => (
  <Figure>{formatNaira(minor)}</Figure>
);
function Figure({ children }: { children: string }) {
  const { weight } = useAround();
  return <Text style={moneyFace(weight)}>{children}</Text>;
}
const AMOUNT = /(₦\d[\d,]*)/;
/** Words with prices or tip amounts in them: never hidden, as <Price>. */
export const Words = ({ of }: { of: string }) =>
  of
    .split(AMOUNT)
    .map((part, i) => (i % 2 === 0 ? part : <Figure key={i}>{part}</Figure>));

/** A row that opens something, and what it is set to now. */
export const SetRow = ({
  title,
  now,
  after,
  first = false,
  ...to
}: {
  title: string;
  now: ReactNode;
  after?: ReactNode;
  first?: boolean;
  href?: string;
  onPress?: () => void;
}) => (
  <Row
    on="sheet"
    first={first}
    title={title}
    small={now}
    {...(after ? { after } : {})}
    {...to}
  />
);

/** One line of a list with its own buttons: a link, a device, an app. */
export function Line({
  title,
  small,
  first,
  children,
}: {
  title: ReactNode;
  small: readonly string[];
  first: boolean;
  children?: ReactNode;
}) {
  const c = useInk('sheet');
  return (
    <View
      style={[
        styles.line,
        first ? null : { borderTopWidth: 1, borderTopColor: c.line },
      ]}
    >
      <View style={styles.lineWords}>
        {typeof title === 'string' ? (
          <Txt kind="strong" color={c.ink}>
            {title}
          </Txt>
        ) : (
          title
        )}
        {small.map((words) => (
          <Txt key={words} kind="tiny" color={c.quiet}>
            {words}
          </Txt>
        ))}
      </View>
      {children}
    </View>
  );
}

/** Saved on another device while this was open: what is typed stays until they choose. */
export function Elsewhere({
  live,
}: {
  live: { changedElsewhere: boolean; showLatest: () => void };
}) {
  const t = useTheme();
  if (!live.changedElsewhere) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.slip, { backgroundColor: t.sheetTile }]}
    >
      <Txt kind="small" weight={700} color={t.sheetInk}>
        Changed on another device
      </Txt>
      <Txt kind="small" color={t.sheetInk}>
        What you’re typing is still here.
      </Txt>
      <TextButton
        label="Show the latest"
        color={t.sheetLink}
        onPress={live.showLatest}
      />
    </View>
  );
}

/** One of a few, in a row that wraps: amounts and colours, with their own words left as they are. */
export function Pick<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: ReactNode; name: string; dot?: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const t = useTheme();
  return (
    <View>
      <Txt kind="small" weight={600} color={t.sheetInk} style={styles.under}>
        {label}
      </Txt>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={styles.pick}
      >
        {options.map((option) => {
          const on = option.id === value;
          return (
            <Press
              key={option.id}
              accessibilityRole="radio"
              accessibilityLabel={option.name}
              accessibilityState={{ checked: on }}
              onPress={() => onChange(option.id)}
              style={[
                styles.chip,
                { backgroundColor: on ? t.sheetInk : t.sheetTile },
              ]}
            >
              {option.dot && (
                <View style={[styles.dot, { backgroundColor: option.dot }]} />
              )}
              <Txt kind="small" weight={700} color={on ? t.sheet : t.sheetInk}>
                {option.label}
              </Txt>
            </Press>
          );
        })}
      </View>
    </View>
  );
}

/**
 * A sheet's own fields and hooks: made afresh each time it opens, and kept until it has slid away.
 */
export function Fresh({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  const [kept, setKept] = useState(open);
  if (open && !kept) setKept(true);
  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => setKept(false), 450);
    return () => clearTimeout(timer);
  }, [open]);
  return kept ? children : null;
}

const styles = StyleSheet.create({
  soft: { marginTop: 6 },
  under: { marginTop: 18 },
  acts: { gap: 8, marginTop: 16 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 60,
    paddingVertical: 8,
  },
  lineWords: { flex: 1, minWidth: 0 },
  slip: {
    marginTop: 10,
    paddingTop: 12,
    paddingHorizontal: 14,
    borderRadius: RADIUS.slip,
  },
  pick: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#00000033',
  },
});
