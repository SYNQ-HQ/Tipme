import * as Clipboard from 'expo-clipboard';
import { use, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import { useRead as useOneRead } from '@/components/dashboard-redesign/dev-parts';
import type { SessionResult } from '@/lib/session-client';
import { usePull, useSeenAgain } from '~/business/again';
import { Icon } from '~/ui/icon';
import {
  Bones,
  Card,
  LoadFailed,
  Problem,
  Tag,
  useInk,
  words,
  type On,
} from '~/ui/parts';
import { Button, buzz, Press } from '~/ui/press';
import { BRAND, RADIUS, TAP, useTheme } from '~/ui/theme';
import { Txt, type Kind } from '~/ui/type';
import { LeaveSheet, Said } from '~/withdraw/parts';

/** The phone's own typewriter face, for code. */
export const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** The website's read, done again when the page is pulled down or seen again. */
export function useRead<T>(read: () => Promise<SessionResult<T>>) {
  const one = useOneRead(read);
  usePull(one.reload);
  useSeenAgain(one.reload);
  return one;
}

export const Wait = ({ words: label }: { words: string }) => (
  <Card>
    <Bones heights={[24, 52, 52]} label={label} />
  </Card>
);

/** "Your keys didn’t load." */
export const Failed = ({
  what,
  onRetry,
}: {
  what: string;
  onRetry: () => Promise<unknown>;
}) => (
  <LoadFailed
    title={`${what} didn’t load.`}
    body="Check your connection and try again."
    onRetry={onRetry}
  />
);

/** A piece of code among other words. */
export const Mono = ({ children }: { children: ReactNode }) => (
  <Txt style={styles.mono}>{children}</Txt>
);

/** Words on the coloured ground, between cards. */
export function Note({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Txt kind="small" weight={600} color={t.ink} style={styles.note}>
      {words(children)}
    </Txt>
  );
}

/** Quieter words: on a black card, or on a white panel or sheet. */
export function Soft({
  children,
  on = 'sheet',
  kind = 'body',
}: {
  children: ReactNode;
  on?: On;
  kind?: Kind;
}) {
  const c = useInk(on);
  return (
    <Txt kind={kind} color={c.quiet} style={styles.soft}>
      {words(children)}
    </Txt>
  );
}

/** Something to know before going on, with what to do about it: white on the ground, or in a sheet. */
export function Told({
  title,
  children,
  acts,
  inside = false,
}: {
  title: string;
  children: string;
  acts?: ReactNode;
  inside?: boolean;
}) {
  const t = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.told,
        { backgroundColor: inside ? t.sheetTile : t.sheet },
        inside ? styles.toldInside : null,
      ]}
    >
      <Txt weight={700} color={t.sheetInk}>
        {title}
      </Txt>
      <Txt kind="small" color={t.sheetInk}>
        {words(children)}
      </Txt>
      {acts ? <Acts>{acts}</Acts> : null}
    </View>
  );
}

/** What is wrong, on a black card. */
export const Wrong = ({ text }: { text: string }) => (
  <Said text={text} color="#ffb4ad" />
);

/** The next page of a list, and that it didn't come. */
export const Older = ({
  more,
  onPress,
}: {
  more: '' | 'busy' | 'failed';
  onPress: () => void;
}) => (
  <>
    <Acts>
      <Button
        small
        kind="card"
        label="Show older"
        busy={more === 'busy'}
        onPress={onPress}
      />
    </Acts>
    <Wrong text={more === 'failed' ? 'That didn’t load. Try again.' : ''} />
  </>
);

/** Buttons beside each other, or under each other when they don't fit. */
export const Acts = ({ children }: { children: ReactNode }) => (
  <View style={styles.acts}>{children}</View>
);

/**
 * Something copied word for word. Code keeps its lines and slides sideways in its own box; an address
 * or a secret (`wrap`) goes on to the next line, so all of it is in sight.
 */
export function Copyable({
  text,
  label = 'Copy',
  on = 'sheet',
  wrap = false,
  share,
  disabled = false,
  onCopied,
  testID,
}: {
  text: string;
  label?: string;
  on?: On;
  wrap?: boolean;
  /** A second button, to send it to another device or app. */
  share?: string;
  disabled?: boolean;
  onCopied?: () => void;
  testID?: string;
}) {
  const t = useTheme();
  const c = useInk(on);
  const [said, setSaid] = useState<'' | 'done' | 'by-hand'>('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    const done = await Clipboard.setStringAsync(text).catch(() => false);
    clearTimeout(timer.current);
    if (!done) return setSaid('by-hand');
    buzz.done();
    AccessibilityInfo.announceForAccessibility('Copied');
    setSaid('done');
    timer.current = setTimeout(() => setSaid(''), 2400);
    onCopied?.();
  };
  const send = () =>
    void Share.share({ message: text })
      .then((result) => {
        // Android doesn't say whether anything was done with it, so there only a copy counts.
        if (Platform.OS === 'ios' && result.action === Share.sharedAction)
          onCopied?.();
      })
      .catch(() => undefined);
  const code = (
    <Txt testID={testID} selectable color={BRAND.white} style={styles.code}>
      {text}
    </Txt>
  );
  const box = {
    backgroundColor:
      on === 'card' || t.look === 'dark' ? '#ffffff14' : BRAND.black,
  };
  return (
    <View style={styles.copyable}>
      {wrap ? (
        <View style={[styles.box, styles.inside, box]}>{code}</View>
      ) : (
        <ScrollView
          horizontal
          nestedScrollEnabled
          indicatorStyle="white"
          style={[styles.box, box]}
          contentContainerStyle={styles.inside}
        >
          {code}
        </ScrollView>
      )}
      <View style={styles.acts}>
        <Button
          small
          kind={on === 'card' ? 'card' : 'quiet'}
          icon={said === 'done' ? 'check' : 'copy'}
          label={said === 'done' ? 'Copied' : label}
          disabled={disabled}
          onPress={() => void copy()}
        />
        {share && (
          <Button
            small
            kind={on === 'card' ? 'card' : 'quiet'}
            icon="share"
            label={share}
            disabled={disabled}
            onPress={send}
          />
        )}
      </View>
      <Said
        color={c.ink}
        text={
          said === 'by-hand'
            ? 'We couldn’t copy it. Press and hold it to select it, then copy it.'
            : ''
        }
      />
    </View>
  );
}

/** To the plans, from inside a sheet. */
export function SeePro() {
  const leave = use(LeaveSheet);
  return (
    <Button
      small
      kind="white"
      label="See Pro"
      href="/dashboard/pro"
      onPress={leave}
    />
  );
}

/** How a phone's keyboard treats a web address. */
export const ADDRESS = {
  keyboardType: 'url',
  autoCapitalize: 'none',
  autoCorrect: false,
  spellCheck: false,
  autoComplete: 'off',
} as const;

/** Some of several. An id is the API's own name for one, shown for whoever is writing the code. */
export function Checks<T extends string>({
  legend,
  options,
  chosen,
  problem,
  coded = true,
  onChange,
}: {
  legend: string;
  options: readonly { id: T; name: string; small?: string }[];
  chosen: readonly string[];
  problem?: string | null;
  /** The ids are the API's names, worth showing. */
  coded?: boolean;
  onChange: (id: T, on: boolean) => void;
}) {
  const c = useInk('sheet');
  return (
    <View>
      <Legend>{legend}</Legend>
      {options.map((option) => {
        const on = chosen.includes(option.id);
        return (
          <Press
            key={option.id}
            give={0.99}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            accessibilityLabel={
              option.small ? `${option.name}. ${option.small}` : option.name
            }
            onPress={() => {
              buzz.step();
              onChange(option.id, !on);
            }}
            style={styles.check}
          >
            <View
              style={[
                styles.tick,
                on
                  ? { backgroundColor: BRAND.purple, borderColor: BRAND.purple }
                  : null,
              ]}
            >
              {on && (
                <Icon name="check" color={BRAND.white} size={14} width={3} />
              )}
            </View>
            <View style={styles.grow}>
              <Txt weight={600} color={c.ink} style={styles.checkName}>
                {option.name}
              </Txt>
              {option.small && (
                <Txt kind="tiny" color={c.quiet}>
                  {option.small}
                </Txt>
              )}
              {coded && (
                <Txt kind="label" color={c.quiet} style={styles.mono}>
                  {option.id}
                </Txt>
              )}
            </View>
          </Press>
        );
      })}
      <Problem>{problem}</Problem>
    </View>
  );
}

/** What a group of choices is about, above it. */
export function Legend({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Txt
      kind="small"
      weight={600}
      color={t.sheetInk}
      accessibilityRole="header"
      style={styles.legend}
    >
      {children}
    </Txt>
  );
}

/** More of something, opened by its own name. */
export function More({
  name,
  on = 'card',
  open: starts = false,
  children,
}: {
  name: string;
  on?: On;
  /** Open whatever was pressed: something in it needs looking at. */
  open?: boolean;
  children: ReactNode;
}) {
  const c = useInk(on);
  const [chosen, setChosen] = useState(false);
  const open = chosen || starts;
  return (
    <>
      <Press
        give={0.99}
        accessibilityLabel={name}
        accessibilityState={{ expanded: open }}
        onPress={() => setChosen(!open)}
        style={styles.more}
      >
        <Txt weight={700} color={c.ink} style={styles.grow}>
          {name}
        </Txt>
        <View style={open ? styles.turned : undefined}>
          <Icon name="chev" color={c.ink} size={17} />
        </View>
      </Press>
      {open && children}
    </>
  );
}

/** A tag, or a plain one for a state that is neither good nor bad. */
export function Mark({
  tone,
  on = 'sheet',
  children,
}: {
  tone: 'plain' | 'wait' | 'good' | 'bad';
  on?: On | 'ground';
  children: string;
}) {
  const t = useTheme();
  if (tone !== 'plain')
    return (
      <Tag tone={tone} on={on === 'sheet' ? 'sheet' : 'card'}>
        {children}
      </Tag>
    );
  const [bg, ink] =
    on === 'ground'
      ? [t.tileOn, t.ink]
      : on === 'card'
        ? ['#ffffff24', t.cardInk]
        : [t.sheetTile, t.sheetInk];
  return (
    <View style={[styles.mark, { backgroundColor: bg }]}>
      <Txt kind="label" weight={700} color={ink}>
        {children}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  mono: { fontFamily: MONO, letterSpacing: 0 },
  note: { marginHorizontal: 4, marginVertical: 2 },
  soft: { marginTop: 4 },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  told: {
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: RADIUS.notice,
    borderCurve: 'continuous',
    gap: 4,
  },
  toldInside: { marginTop: 12, borderRadius: RADIUS.slip },
  copyable: { marginVertical: 10 },
  box: { borderRadius: 16, borderCurve: 'continuous', flexGrow: 0 },
  inside: { padding: 14 },
  code: {
    fontFamily: MONO,
    fontSize: 13.5,
    lineHeight: 20,
    letterSpacing: 0,
  },
  legend: { marginTop: 18, marginBottom: 2 },
  check: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    minHeight: TAP,
    paddingVertical: 8,
  },
  checkName: { lineHeight: 22 },
  tick: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 22,
    height: 22,
    borderWidth: 2,
    borderRadius: 7,
    borderColor: '#8b8596',
  },
  grow: { flex: 1, minWidth: 0 },
  more: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: TAP + 4,
  },
  turned: { transform: [{ rotate: '90deg' }] },
  mark: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    alignSelf: 'flex-start',
  },
});
