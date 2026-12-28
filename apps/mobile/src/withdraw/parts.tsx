import { useIsFocused } from 'expo-router';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import { Icon } from '~/ui/icon';
import { Pair, words } from '~/ui/parts';
import { Button, Press, TextButton, type ButtonKind } from '~/ui/press';
import { TAP, useTheme } from '~/ui/theme';
import { Txt, type Kind, type TextHandle } from '~/ui/type';

// Small pieces the money screens share: Tips, Withdraw, Earnings and the reports.

/** A panel's own heading. */
export function Heading({
  children,
  ref,
}: {
  children: string;
  ref?: Ref<TextHandle>;
}) {
  const t = useTheme();
  return (
    <Txt
      ref={ref}
      kind="panel"
      color={t.sheetInk}
      accessibilityRole="header"
      style={styles.heading}
    >
      {children}
    </Txt>
  );
}
/** Quieter words on a white panel; `small` for what stands under a button. */
export function Quiet({
  children,
  small = false,
}: {
  children: ReactNode;
  small?: boolean;
}) {
  const t = useTheme();
  const kind: Kind = small ? 'small' : 'body';
  return (
    <Txt kind={kind} color={t.sheetQuiet} style={styles.quiet}>
      {words(children)}
    </Txt>
  );
}

/** Closes the sheet these are in: a screen opened from a sheet would open behind it. */
export const LeaveSheet = createContext<() => void>(() => undefined);
export function PanelLink({ label, href }: { label: string; href: string }) {
  const t = useTheme();
  return (
    <TextButton
      label={label}
      href={href}
      onPress={useContext(LeaveSheet)}
      color={t.sheetLink}
    />
  );
}
/** A button that goes to another screen. */
export function GoButton({
  label,
  href,
  kind = 'quiet',
}: {
  label: string;
  href: string;
  kind?: ButtonKind;
}) {
  return (
    <Button
      full
      kind={kind}
      label={label}
      href={href}
      onPress={useContext(LeaveSheet)}
    />
  );
}

/** What it is and its value, line by line, leaving out what there is nothing to say of. */
export function Pairs({
  rows,
  testID,
}: {
  rows: readonly (readonly [label: string, value: ReactNode] | null)[];
  testID?: string;
}) {
  return (
    <View testID={testID} style={styles.pairs}>
      {rows
        .filter((row) => row !== null)
        .map(([label, value], i) => (
          <Pair key={label} label={label} first={i === 0}>
            {value}
          </Pair>
        ))}
    </View>
  );
}

/** How a list of things to do is spaced under a sheet's words. */
export const Acts = ({ children }: { children: ReactNode }) => (
  <View style={styles.acts}>{children}</View>
);

/** A screen reader says these words when they appear. */
export function useReadOut(text: string): void {
  useEffect(() => {
    if (text) AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
}
/** What just changed by itself, in words: on the screen, and read out. */
export function Said({ text, color }: { text: string; color?: string }) {
  const t = useTheme();
  useReadOut(text);
  if (!text) return null;
  return (
    <Txt kind="small" weight={600} color={color ?? t.ink}>
      {text}
    </Txt>
  );
}

/** A question whose answer opens under it, on a black card. */
export function Disclosure({
  question,
  children,
}: {
  question: string;
  children: string;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={[styles.disclosure, { backgroundColor: t.card }]}>
      <Press
        give={0.99}
        accessibilityLabel={question}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={styles.question}
      >
        <Txt weight={700} color={t.cardInk} style={styles.grow}>
          {question}
        </Txt>
        <View style={open ? styles.turned : undefined}>
          <Icon name="chev" color={t.cardInk} size={17} />
        </View>
      </Press>
      {open && (
        <Txt color={t.cardQuiet} style={styles.answer}>
          {children}
        </Txt>
      )}
    </View>
  );
}

/** An amount inside a title or a button, which take only plain words: null while amounts are hidden. */
export function useNairaWords() {
  const hidden = useAmountsHidden();
  return (minor: string | bigint) => (hidden ? null : formatNaira(minor));
}

const styles = StyleSheet.create({
  heading: { marginTop: 2 },
  quiet: { marginTop: 6 },
  pairs: { marginVertical: 8 },
  acts: { gap: 8, marginTop: 14 },
  disclosure: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 28,
    borderCurve: 'continuous',
  },
  question: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: TAP + 4,
  },
  turned: { transform: [{ rotate: '90deg' }] },
  answer: { paddingBottom: 12 },
  grow: { flex: 1 },
});

/**
 * The phone's bottom bar draws all its screens as the app opens. One that asks for money figures waits
 * until it is first looked at.
 */
export function WhenSeen({ children }: { children: ReactNode }) {
  const t = useTheme();
  const focused = useIsFocused();
  const [seen, setSeen] = useState(focused);
  if (focused && !seen) setSeen(true);
  return seen ? (
    children
  ) : (
    <View style={[styles.grow, { backgroundColor: t.ground }]} />
  );
}
/** Such a screen also stays where it is while others are open: coming back reads it again, as a visit does. */
export function useReturn(read: () => void): void {
  const focused = useIsFocused();
  const latest = useRef(read);
  const was = useRef(true);
  useEffect(() => {
    latest.current = read;
  });
  useEffect(() => {
    if (focused && !was.current) latest.current();
    was.current = focused;
  }, [focused]);
}
