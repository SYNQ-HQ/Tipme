import { useEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import Svg, { G, Path, Rect, SvgXml } from 'react-native-svg';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { API_ORIGIN } from '@/lib/avatar-source';
import { readPicture } from '@/lib/business/logo';
import type { GivingCode } from '@/lib/giving/codes';
import { givingImageSource } from '@/lib/giving/image-source';
import { loadGivingCodes } from '@/lib/giving/setup-api';
import { roundedQr } from '@/lib/poster-business-qr';
import { codesTitle } from '@/lib/redesign-giving-lists';
import { SIGN_INKS, type SignInk } from '@/lib/redesign-sign';
import { sendPicture, type ViewHandle } from '~/qr/files';
import { Card } from '~/ui/parts';
import { Button, type ButtonKind } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { FONT, Txt } from '~/ui/type';
import { Acts } from './parts';
import { placeOf } from './places';
import { SIGN, signLabel, signSvg } from './sign';

/**
 * The codes of a verified organisation, read afresh, and its logo ready to draw. `codes` is undefined while it
 * reads and null when the read failed; `logo` is undefined while it loads. The website's hook for this draws
 * on a canvas, so the phone asks for the same things itself.
 */
export function useCodes(organisation: GivingOrganisationDetail, visits = 0) {
  const { status, logoPath } = organisation;
  const verified = status === 'verified';
  const [codes, setCodes] = useState<GivingCode[] | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!verified) return;
    let live = true;
    void loadGivingCodes(organisation, window.location.origin).then((read) => {
      // A later read that fails leaves what is shown.
      if (live) setCodes((shown) => read ?? shown ?? null);
    });
    return () => {
      live = false;
    };
  }, [organisation, verified, attempt, visits]);
  const [drawn, setDrawn] = useState<{
    path: string | null | undefined;
    logo: string | null;
  }>();
  useEffect(() => {
    let live = true;
    const from = givingImageSource(logoPath, API_ORIGIN);
    void (from ? readPicture(from) : Promise.resolve(null)).then((logo) => {
      if (live) setDrawn({ path: logoPath, logo });
    });
    return () => {
      live = false;
    };
  }, [logoPath]);
  return {
    codes,
    logo: drawn && drawn.path === logoPath ? drawn.logo : undefined,
    retry: () => {
      setCodes((shown) => shown ?? undefined);
      setAttempt((n) => n + 1);
    },
  };
}

/** Paused, or not verified yet: why there is no code. */
export function NoCodes({
  organisation: { id, name, status, role, verification },
}: {
  organisation: GivingOrganisationDetail;
}) {
  const t = useTheme();
  const paused = status === 'suspended';
  return (
    <Card>
      <Txt kind="lead" color={t.cardInk}>
        {paused
          ? 'No codes while you’re paused'
          : 'Your codes come once TipMe verifies you'}
      </Txt>
      <Txt kind="small" color={t.cardQuiet}>
        {paused
          ? `TipMe has paused ${name}, so its codes can’t be printed for now.`
          : 'So no code goes up before you can take gifts.'}
      </Txt>
      {!paused && role === 'owner' && (
        <Acts>
          <Button
            label={
              verification === 'submitted'
                ? 'See what you sent'
                : 'Send your details'
            }
            kind="white"
            small
            href={placeOf(id, 'check')}
          />
        </Acts>
      )}
    </Card>
  );
}

const HEART =
  'M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z';

/** The code as the website draws it: rounded, with purple corners and the heart in the middle. */
export function QrPicture({ code, side }: { code: GivingCode; side: number }) {
  const { n, d, eyes, logo } = useMemo(() => roundedQr(code.url), [code.url]);
  const at = n / 2;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Code for ${codesTitle(code)}`}
      style={[styles.code, { width: side, height: side }]}
    >
      <Svg width={side} height={side} viewBox={`-1 -1 ${n + 2} ${n + 2}`}>
        <Rect x={-1} y={-1} width={n + 2} height={n + 2} fill="#fff" />
        {eyes.map(([x, y]) => (
          <G key={`${x}-${y}`}>
            <Rect
              x={x + 0.5}
              y={y + 0.5}
              width={6}
              height={6}
              rx={2}
              fill="none"
              stroke="#7a32f9"
              strokeWidth={1}
            />
            <Rect
              x={x + 2}
              y={y + 2}
              width={3}
              height={3}
              rx={1}
              fill="#7a32f9"
            />
          </G>
        ))}
        <Path d={d} fill="#0b0b0b" />
        <Rect
          x={at - logo / 2}
          y={at - logo / 2}
          width={logo}
          height={logo}
          rx={1.8}
          fill="#7a32f9"
        />
        <Path
          transform={`translate(${at - 2.1} ${at - 2}) scale(.135)`}
          d={HEART}
          fill="#fff"
        />
      </Svg>
    </View>
  );
}

const onScreen = (weight: 600 | 700 | 800) => FONT[weight];

/** One code's sign, `width` wide. */
export function SignPicture({
  code,
  organisation,
  logo,
  ink,
  width,
}: {
  code: GivingCode;
  organisation: string;
  logo: string | null;
  ink: SignInk;
  width: number;
}) {
  const xml = useMemo(
    () => signSvg({ code, organisation, logo, ink, font: onScreen }),
    [code, organisation, logo, ink],
  );
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={signLabel(code)}
    >
      <SvgXml
        xml={xml}
        width={width}
        height={(width * SIGN.height) / SIGN.width}
      />
    </View>
  );
}

/** Sends a code's sign as a picture: to keep, to a printer's shop, to a chat. */
export function ShareSign({
  code,
  organisation,
  logo,
  kind,
  small,
  full,
}: {
  code: GivingCode;
  organisation: string;
  /** Undefined until it is here: nothing is sent before. */
  logo: string | null | undefined;
  kind: ButtonKind;
  small?: boolean;
  full?: boolean;
}) {
  const picture = useRef<ViewHandle>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const name = code.path.replace(/^\/give\//, '').replace(/\//g, '-');
    const sent = await sendPicture(picture, {
      file: `tipme-give-${name}.png`,
      save: false,
    });
    setBusy(false);
    if (sent === 'failed') say('We couldn’t save it. Please try again.');
  };
  return (
    <>
      <Button
        label="Share"
        hint={`The code for ${codesTitle(code)}`}
        kind={kind}
        small={small}
        full={full}
        busy={busy}
        disabled={logo === undefined}
        onPress={() => void send()}
      />
      {logo !== undefined && (
        <View
          style={styles.away}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View ref={picture} collapsable={false}>
            <SignPicture
              code={code}
              organisation={organisation}
              logo={logo}
              ink={SIGN_INKS[0]}
              width={SIGN.width / PixelRatio.get()}
            />
          </View>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  code: { overflow: 'hidden', borderRadius: 16, backgroundColor: '#fff' },
  away: { position: 'absolute', left: 10000, top: 0 },
});
