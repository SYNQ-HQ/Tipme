import { useRef, useState, type Ref } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import type { MyProfile } from '@tipme/contracts';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { usePaymentMode } from '@/components/payment-mode-context';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { thankYous } from '@/lib/redesign-lookback';
import { WEB_ORIGIN } from '~/native/config';
import { PICTURE_FAILED, sendPicture, type ViewHandle } from '~/qr/files';
import { OutOfSight } from '~/qr/use-card';
import { Heart } from '~/ui/heart';
import { LiveHeart } from '~/ui/live-heart';
import { Alone } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Purple } from '~/ui/purple';
import { THANKS_ROUND } from '~/ui/stage-look';
import { BRAND } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';

/** 1,080 pixels a side, as the website's. */
const SIDE = 1080 / PixelRatio.get();
const WHITE = BRAND.white;

interface Counted {
  count: number;
  /** "in one week", "in November". */
  when: string;
  /** Their page, as people type it. */
  link: string;
}
const countOf = ({ count, when }: Counted) =>
  thankYous(count, when).slice(0, -when.length).trim();

/**
 * How many thank-yous a week or a month brought, as it will be shared, and the button that shares it: only the
 * count and the link, never a name, a note or an amount.
 */
export function ThankYous({
  count,
  when,
  profile,
  file,
}: {
  count: number;
  when: string;
  profile: MyProfile;
  /** The picture's file name. */
  file: string;
}) {
  const suffix = paymentModeCopy(usePaymentMode()).weekCardSuffix;
  const picture = useRef<ViewHandle>(null);
  const [busy, setBusy] = useState(false);
  const link = `${new URL(WEB_ORIGIN).host.replace(/^www\./, '')}/@${profile.handle}${suffix}`;
  const send = async () => {
    setBusy(true);
    const result = await sendPicture(picture, { file, save: false });
    setBusy(false);
    if (result === 'failed') say(PICTURE_FAILED);
  };
  const said = { count, when, link };
  return (
    <>
      <View testID="thanks" style={styles.card}>
        <Purple />
        <LiveHeart size={150} />
        <View
          accessible
          accessibilityLabel={`${thankYous(count, when)}. ${link}`}
          style={styles.words}
        >
          <Txt kind="note" weight={700} color={WHITE} center style={styles.big}>
            {countOf(said)}
          </Txt>
          <Txt
            kind="note"
            weight={600}
            color={WHITE}
            center
            style={styles.when}
          >
            {when}
          </Txt>
          <Txt kind="small" color={WHITE} center style={styles.link}>
            {link}
          </Txt>
        </View>
      </View>
      <Button
        full
        kind="purple"
        label="Share"
        busy={busy}
        onPress={() => void send()}
      />
      <OutOfSight>
        <Picture ref={picture} {...said} />
      </OutOfSight>
    </>
  );
}

/** The square that is shared. Nothing else is passed in, so nothing private can reach it. */
function Picture({ ref, ...said }: Counted & { ref: Ref<ViewHandle> }) {
  // One line each, drawn smaller when it is long.
  const line = (text: string, weight: 600 | 700, part: number, top: number) => (
    <Txt
      kind="note"
      center
      weight={weight}
      color={WHITE}
      numberOfLines={1}
      adjustsFontSizeToFit
      allowFontScaling={false}
      style={{
        fontSize: SIDE * part,
        lineHeight: SIDE * part * 1.3,
        letterSpacing: SIDE * part * -0.03,
        marginTop: SIDE * top,
      }}
    >
      {text}
    </Txt>
  );
  return (
    <View
      ref={ref}
      testID="thank-you-picture"
      collapsable={false}
      style={styles.picture}
    >
      <Purple />
      <Heart mood="glad" size={SIDE * 0.52} />
      {line(countOf(said), 700, 112 / 1080, 0.02)}
      {line(said.when, 600, 60 / 1080, 0)}
      {line(said.link, 600, 38 / 1080, 0.05)}
    </View>
  );
}

/** A week or month without tips: only the link to share, and only where someone can tip on it. */
export function NoThanks({
  title,
  profile,
}: {
  title: string;
  profile: MyProfile;
}) {
  const { share } = useShareLink();
  const live = profile.pageState === 'live' && !profile.suspended;
  return (
    <Alone
      art={<Heart mood="wonder" size={150} />}
      title={title}
      body={
        live
          ? 'Your thank-yous are counted here as they arrive.'
          : 'Your page is offline, so nobody could tip you.'
      }
    >
      {live && (
        <Button kind="purple" label="Share link" onPress={() => void share()} />
      )}
    </Alone>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    paddingTop: 26,
    paddingBottom: 24,
    paddingHorizontal: 20,
    borderRadius: THANKS_ROUND,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  words: { alignItems: 'center', marginTop: 6 },
  big: { fontSize: 34, lineHeight: 40, letterSpacing: -1.36 },
  when: { fontSize: 20, lineHeight: 26, letterSpacing: -0.4 },
  link: { marginTop: 14 },
  picture: {
    width: SIDE,
    height: SIDE,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SIDE * 0.06,
    overflow: 'hidden',
  },
});
