import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import Svg, {
  ClipPath,
  Defs,
  G,
  Image as SvgImage,
  Path,
  Rect,
  Text as SvgText,
} from 'react-native-svg';
import { businessLogoSource } from '@/lib/avatar-source';
import { codeUrl, printedLink } from '@/lib/business-sign';
import { roundedQr } from '@/lib/poster-business-qr';
import { SIGN_INKS } from '@/lib/redesign-sign';
import { API_ORIGIN, WEB_ORIGIN } from '~/native/config';
import {
  keptWords,
  PICTURE_FAILED,
  sendPicture,
  type ViewHandle,
} from '~/qr/files';
import { OutOfSight } from '~/qr/use-card';
import { readPicture } from '~/swaps/lib/business/logo';
import type { On } from '~/ui/parts';
import { Button } from '~/ui/press';
import { say } from '~/ui/toast';
import { FONT } from '~/ui/type';
import { staffBadge, type Sign } from './sign';

export const WEB_HOST = WEB_ORIGIN.replace(/^https?:\/\//, '');

/** The public logo, as a code's page gives it, ready to draw and print; undefined while it loads. */
export function useSignLogo(path: string | undefined) {
  const [read, setRead] = useState<{ path: string; logo: string | null }>();
  useEffect(() => {
    const url = businessLogoSource(path, API_ORIGIN);
    if (!path || !url) return;
    let live = true;
    void readPicture(url).then((logo) => {
      if (live) setRead({ path, logo });
    });
    return () => {
      live = false;
    };
  }, [path]);
  if (!businessLogoSource(path, API_ORIGIN)) return null;
  return read?.path === path ? read?.logo : undefined;
}

/** A sign or badge as it is saved and printed. */
export function SignPicture({
  sign,
  logo = null,
  label,
  onLogo,
}: {
  sign: Sign;
  logo?: string | null;
  label: string;
  onLogo?: () => void;
}) {
  const { width, height, ink, code, logo: mark } = sign;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
      <Svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', aspectRatio: width / height }}
      >
        <Rect width={width} height={height} fill={ink.paper} />
        {mark && logo && (
          <>
            <Defs>
              <ClipPath id="logo">
                <Rect
                  x={mark.x}
                  y={mark.y}
                  width={mark.side}
                  height={mark.side}
                  rx={mark.radius}
                />
              </ClipPath>
            </Defs>
            <SvgImage
              href={{ uri: logo }}
              x={mark.x}
              y={mark.y}
              width={mark.side}
              height={mark.side}
              preserveAspectRatio="xMidYMid slice"
              clipPath="url(#logo)"
              onLoad={onLogo}
            />
          </>
        )}
        {sign.words.map((line, i) => (
          <SvgText
            key={i}
            x={line.x}
            y={line.y}
            fontFamily={FONT[line.weight]}
            fontSize={line.size}
            textAnchor={line.anchor}
            fill={ink.ink}
          >
            {line.text}
          </SvgText>
        ))}
        <Rect
          x={code.x}
          y={code.y}
          width={code.side}
          height={code.side}
          rx={code.side * 0.06}
          fill="#ffffff"
        />
        <G
          transform={`translate(${code.x} ${code.y}) scale(${code.side / code.cells})`}
        >
          <Path d={code.d} fill="#0b0b0b" />
        </G>
      </Svg>
    </View>
  );
}

type Job = { sign: Sign; logo: string | null; file: string; pixels: number };

/** Makes a picture of a sign, as large as the website's, and hands it to the phone to keep. */
export function useSaveSign() {
  const [job, setJob] = useState<Job | null>(null);
  const [drawn, setDrawn] = useState<Job | null>(null);
  const view = useRef<ViewHandle>(null);
  const waits = Boolean(job?.sign.logo && job.logo);
  useEffect(() => {
    if (!job) return;
    // A logo that never draws doesn't keep the code from being saved.
    const timer = setTimeout(() => setDrawn(job), waits ? 2500 : 50);
    return () => clearTimeout(timer);
  }, [job, waits]);
  useEffect(() => {
    if (!drawn) return;
    void sendPicture(view, { file: drawn.file, save: true }).then((how) => {
      setJob(null);
      setDrawn(null);
      if (how === 'failed') say(PICTURE_FAILED);
      const kept = keptWords(how);
      if (kept) say(kept);
    });
  }, [drawn]);
  return {
    saving: job?.file ?? null,
    save: (next: Job) => setJob((now) => now ?? next),
    /** Drawn where nobody sees it, only while it is being saved. */
    stage: job && (
      <OutOfSight>
        <View
          ref={view}
          collapsable={false}
          style={{ width: job.pixels / PixelRatio.get() }}
        >
          <SignPicture
            sign={job.sign}
            logo={job.logo}
            label=""
            onLogo={() => setDrawn(job)}
          />
        </View>
      </OutOfSight>
    ),
  };
}

/** A person's badge at a place, opening their tip page there, and its button (staff-badge.tsx). */
export function StaffBadge({
  path,
  name,
  business,
  label,
  fileName,
  on = 'sheet',
  children,
}: {
  /** The code's address, without the site. */
  path: string;
  name: string;
  business: string;
  /** Whose badge it is, for a screen reader. */
  label: string;
  fileName: string;
  /** On a black card its button is white and says only "Download". */
  on?: On;
  /** Between the picture and its button. */
  children?: ReactNode;
}) {
  const url = codeUrl(WEB_ORIGIN, path.includes('?') ? path : `${path}?src=qr`);
  const sign = useMemo(
    () =>
      staffBadge({ url, name, business, host: WEB_HOST, ink: SIGN_INKS[0] }),
    [url, name, business],
  );
  const { save, saving, stage } = useSaveSign();
  return (
    <>
      <View style={styles.badge}>
        <SignPicture
          sign={sign}
          label={`${label}: QR code for ${printedLink(url)}`}
        />
      </View>
      {children}
      <Button
        full={on === 'sheet'}
        small={on === 'card'}
        kind={on === 'card' ? 'white' : 'black'}
        label={on === 'card' ? 'Download' : 'Download badge'}
        hint={label}
        busy={saving !== null}
        onPress={() => save({ sign, logo: null, file: fileName, pixels: 1020 })}
        style={{ marginTop: 14 }}
      />
      {stage}
    </>
  );
}

const HEART =
  'M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z';

/** A place's code as its card shows it: rounded, with the heart (qr-code.tsx on the website). */
export function PlaceCode({
  text,
  label,
  side,
}: {
  text: string;
  label: string;
  /** Larger than on its card. */
  side?: number;
}) {
  const { n, d, eyes, logo } = useMemo(() => roundedQr(text), [text]);
  const middle = n / 2;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[styles.code, side ? { width: side, height: side } : null]}
    >
      <Svg viewBox={`-1 -1 ${n + 2} ${n + 2}`} style={styles.fill}>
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
          x={middle - logo / 2}
          y={middle - logo / 2}
          width={logo}
          height={logo}
          rx={1.8}
          fill="#7a32f9"
        />
        <Path
          transform={`translate(${middle - 2.1} ${middle - 2}) scale(.135)`}
          d={HEART}
          fill="#fff"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    marginTop: 14,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: '#8b8596',
    overflow: 'hidden',
  },
  code: {
    width: 124,
    height: 124,
    padding: 6,
    borderRadius: 18,
    borderCurve: 'continuous',
    backgroundColor: '#fff',
  },
  fill: { flex: 1 },
});
