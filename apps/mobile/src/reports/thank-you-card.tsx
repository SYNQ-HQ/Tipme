import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  FadeInDown,
  useReducedMotion,
} from 'react-native-reanimated';
import type { MyProfile } from '@tipme/contracts';
import type { WeekNote } from '@/components/dashboard/week-notes';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { usePaymentMode } from '@/components/payment-mode-context';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { countAt, countsOneByOne, thankYous } from '@/lib/redesign-lookback';
import { WEB_ORIGIN } from '~/native/config';
import { PICTURE_FAILED, sendPicture, type ViewHandle } from '~/qr/files';
import { OutOfSight } from '~/qr/use-card';
import { Heart } from '~/ui/heart';
import { Panel } from '~/ui/parts';
import { Button, Press } from '~/ui/press';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Said, useReadOut } from '~/withdraw/parts';
import { SqueezedHeart } from './squeezed-heart';
import { ThankYouPicture } from './thank-you-picture';

const WIDEST = 440;
/** How often the count looks at the clock. */
const LOOK_MS = 60;

/**
 * The heart counting a week's or a month's thank-yous: each new one is a squeeze up to five, and one long
 * squeeze while more climb. Then a tap hands over another note. With none it looks puzzled.
 */
export function ThankYouCard({
  count,
  when,
  none,
  notes,
  profile,
  file,
}: {
  count: number;
  /** "in one week", "in November". */
  when: string;
  none: string;
  /** Null while they are read. */
  notes: readonly WeekNote[] | null;
  profile: MyProfile;
  /** The picture's file name. */
  file: string;
}) {
  const suffix = paymentModeCopy(usePaymentMode()).weekCardSuffix;
  const link = `${new URL(WEB_ORIGIN).host}/@${profile.handle}${suffix}`;
  return (
    <Panel testID="thank-yous">
      {count > 0 ? (
        <Counted
          key={`${file}-${count}`}
          {...{ count, when, notes, link, file }}
        />
      ) : (
        <NoneYet
          none={none}
          link={link}
          live={profile.pageState === 'live' && !profile.suspended}
        />
      )}
    </Panel>
  );
}

/** The lilac square: as tall as it is wide, and taller when the words need it. */
function Square({
  children,
  words,
  link,
}: {
  children: (size: number) => ReactNode;
  words: string;
  link: string;
}) {
  const [width, setWidth] = useState(
    Math.min(WIDEST, useWindowDimensions().width - 80),
  );
  return (
    <View
      style={[styles.square, { minHeight: width }]}
      onLayout={({ nativeEvent }: LayoutChangeEvent) =>
        setWidth(nativeEvent.layout.width)
      }
    >
      {children(width * 0.62)}
      <Txt
        kind="figure"
        weight={800}
        center
        color={BRAND.black}
        style={styles.count}
      >
        {words}
      </Txt>
      <Txt
        kind="small"
        weight={600}
        center
        color={BRAND.black}
        style={styles.link}
      >
        {link}
      </Txt>
    </View>
  );
}

/** The squeezes, the count and the blinks: everything the heart does by itself. */
function useCounting(count: number) {
  const still = useReducedMotion();
  const [shown, setShown] = useState(still ? count : 0);
  const [done, setDone] = useState(still);
  const [shut, setShut] = useState(still);
  const [beat, setBeat] = useState(0);
  const opens = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** Shuts the eyes in one squeeze, and opens them after `ms`. */
  const squeeze = (ms: number) => {
    clearTimeout(opens.current);
    setShut(true);
    setBeat((n) => n + 1);
    if (!still) opens.current = setTimeout(() => setShut(false), ms);
  };

  useEffect(() => {
    if (still) return;
    const one = countsOneByOne(count);
    let looks: ReturnType<typeof setInterval> | undefined;
    let last = 0;
    const start = setTimeout(() => {
      const from = Date.now();
      const look = () => {
        const next = countAt(count, Date.now() - from);
        if (next.shown !== last) {
          if (one || last === 0) {
            clearTimeout(opens.current);
            setShut(true);
            setBeat((n) => n + 1);
            // Few: open again before the next. Many: held shut until the number stops.
            if (one) opens.current = setTimeout(() => setShut(false), 380);
          }
          last = next.shown;
          setShown(next.shown);
        }
        if (!next.done) return;
        clearInterval(looks);
        clearTimeout(opens.current);
        setShut(true);
        if (!one) setBeat((n) => n + 1);
        opens.current = setTimeout(() => setShut(false), 1600);
        setDone(true);
      };
      looks = setInterval(look, LOOK_MS);
    }, 600);
    return () => {
      clearTimeout(start);
      clearInterval(looks);
      clearTimeout(opens.current);
    };
  }, [count, still]);

  // A blink now and then once it has counted.
  useEffect(() => {
    if (still || !done) return;
    let open: ReturnType<typeof setTimeout> | undefined;
    let next: ReturnType<typeof setTimeout> | undefined;
    const blink = () => {
      setShut(true);
      open = setTimeout(() => setShut(false), 150);
      next = setTimeout(blink, 2600 + Math.random() * 2600);
    };
    next = setTimeout(blink, 3400);
    return () => {
      clearTimeout(next);
      clearTimeout(open);
    };
  }, [done, still, beat]);

  return { shown, done, shut, beat, squeeze };
}

function Counted({
  count,
  when,
  notes,
  link,
  file,
}: {
  count: number;
  when: string;
  notes: readonly WeekNote[] | null;
  link: string;
  file: string;
}) {
  const t = useTheme();
  const { shown, done, shut, beat, squeeze } = useCounting(count);
  const [at, setAt] = useState(0);
  const [said, setSaid] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const picture = useRef<ViewHandle>(null);
  useReadOut(said);

  const list = notes ?? [];
  const note = list[at % Math.max(1, list.length)];
  const several = list.length > 1;
  const send = async (save: boolean) => {
    if (busy) return;
    setBusy(true);
    setStatus('');
    const result = await sendPicture(picture, { file, save });
    setBusy(false);
    setStatus(
      result === 'failed'
        ? PICTURE_FAILED
        : result === 'saved'
          ? 'Picture saved'
          : '',
    );
  };
  return (
    <>
      {note && <Note key={note.tipId} note={note} />}
      <Press
        give={0.98}
        accessibilityLabel={`${thankYous(count, when)}. ${
          several ? 'Show another note' : 'Squeeze the heart'
        }`}
        onPress={() => {
          if (!done) return;
          squeeze(900);
          if (!several) return;
          const next = (at + 1) % list.length;
          setAt(next);
          const other = list[next];
          if (other) setSaid(`${other.note} From ${other.who}`);
        }}
        style={styles.press}
      >
        <Square words={thankYous(shown, when)} link={link}>
          {(size) => <SqueezedHeart shut={shut} beat={beat} size={size} />}
        </Square>
      </Press>
      <Txt kind="small" center color={t.sheetQuiet} style={styles.soft}>
        {`${several ? 'Tap the heart to read another note. ' : ''}The picture shows only the count and your link, never notes or amounts.`}
      </Txt>
      <View style={styles.acts}>
        <Button
          kind="purple"
          label="Share picture"
          busy={busy}
          onPress={() => void send(false)}
        />
        <Button
          kind="quiet"
          label="Save picture"
          disabled={busy}
          onPress={() => void send(true)}
        />
      </View>
      <Said text={status} color={t.sheetQuiet} />
      <OutOfSight>
        <ThankYouPicture
          ref={picture}
          words={thankYous(count, when)}
          link={link}
        />
      </OutOfSight>
    </>
  );
}

/** What a supporter wrote, on lilac, pointing at the heart. */
function Note({ note }: { note: WeekNote }) {
  return (
    <Animated.View
      accessible
      entering={Platform.OS === 'web' ? undefined : FadeInDown.duration(280)}
      style={styles.note}
    >
      <View style={styles.point} />
      <Txt kind="note" color={BRAND.black} numberOfLines={7}>
        {note.note}
      </Txt>
      <Txt kind="strong" color={BRAND.black} style={styles.who}>
        {note.who}
      </Txt>
    </Animated.View>
  );
}

function NoneYet({
  none,
  link,
  live,
}: {
  none: string;
  link: string;
  live: boolean;
}) {
  const t = useTheme();
  const { share, shared } = useShareLink();
  return (
    <>
      <Square words={none} link={link}>
        {(size) => <Heart mood="wonder" size={size} />}
      </Square>
      <Txt kind="small" center color={t.sheetQuiet} style={styles.soft}>
        Your thank-yous are counted here as they arrive.
      </Txt>
      {/* A page nobody can tip on is never asked to share its link. */}
      {live && (
        <View style={styles.acts}>
          <Button
            kind="purple"
            label="Share my link"
            onPress={() => void share()}
          />
        </View>
      )}
      <Said text={shared} color={t.sheetQuiet} />
    </>
  );
}

const styles = StyleSheet.create({
  press: { width: '100%', maxWidth: WIDEST, alignSelf: 'center' },
  square: {
    width: '100%',
    maxWidth: WIDEST,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 28,
    borderCurve: 'continuous',
    backgroundColor: '#cdb4ff',
  },
  count: { fontVariant: ['tabular-nums'] },
  link: { marginTop: 4 },
  soft: { marginVertical: 12 },
  acts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  note: {
    width: '100%',
    maxWidth: WIDEST,
    alignSelf: 'center',
    marginBottom: 14,
    padding: 20,
    borderRadius: 28,
    borderCurve: 'continuous',
    backgroundColor: '#e7dbff',
  },
  point: {
    position: 'absolute',
    bottom: -8,
    left: '50%',
    width: 20,
    height: 20,
    borderRadius: 4,
    backgroundColor: '#e7dbff',
    transform: [{ rotate: '45deg' }],
  },
  who: { marginTop: 14 },
});
