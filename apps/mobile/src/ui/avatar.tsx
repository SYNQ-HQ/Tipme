import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { API_ORIGIN, avatarSource } from '@/lib/avatar-source';
import { BRAND, useTheme } from './theme';
import { Txt } from './type';

const quiet = {
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

/** A page's photo, or its first letter. Decoration: something beside it names it. */
export function Avatar({
  who,
  size,
  onGround = false,
  letter,
}: {
  who: { name: string; avatarPath: string | null };
  size: number;
  /** On the purple ground a purple circle would vanish: white there. */
  onGround?: boolean;
  /** Drawn in place of the purple letter when there is no photo. */
  letter?: ReactNode;
}) {
  const t = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const white = onGround && t.look !== 'light';
  // Some portraits are the website's own files; the app has no copy, so the letter stands in.
  const picture = who.avatarPath
    ? avatarSource(who.avatarPath, who.name, API_ORIGIN)
    : null;
  const shape = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View
      {...quiet}
      style={[
        styles.mid,
        shape,
        letter ? null : { backgroundColor: white ? BRAND.white : BRAND.purple },
      ]}
    >
      {picture?.src.startsWith('http') && failed !== who.avatarPath ? (
        <Image
          source={picture.src}
          style={shape}
          contentFit="cover"
          onError={() => setFailed(who.avatarPath)}
        />
      ) : (
        (letter ?? (
          <Txt
            weight={800}
            color={white ? BRAND.purple : BRAND.white}
            maxFontSizeMultiplier={1}
            style={{
              fontSize: Math.round(size * 0.42),
              lineHeight: Math.round(size * 0.58),
            }}
          >
            {(Array.from(who.name.trim())[0] ?? '').toUpperCase()}
          </Txt>
        ))
      )}
    </View>
  );
}

/** A business's or organisation's logo, or its first letter on a rounded square. */
export function Logo({
  name,
  src,
  size = 44,
  onGround = false,
  letter,
}: {
  name: string;
  src: string | null;
  size?: number;
  /** Straight on the coloured ground, where a purple tile can't be seen. */
  onGround?: boolean;
  /** Drawn in place of the purple letter when there is no picture. */
  letter?: ReactNode;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (letter && (!src || failed === src)) return letter;
  const shape = {
    width: size,
    height: size,
    borderRadius: Math.round(size * 0.3),
  };
  return (
    <View
      {...quiet}
      style={[
        styles.mid,
        shape,
        {
          backgroundColor:
            onGround || (src && failed !== src) ? BRAND.white : BRAND.purple,
        },
      ]}
    >
      {src && failed !== src ? (
        <Image
          source={src}
          style={shape}
          contentFit="cover"
          onError={() => setFailed(src)}
        />
      ) : (
        <Txt
          weight={800}
          color={onGround ? BRAND.purple : BRAND.white}
          maxFontSizeMultiplier={1}
          style={{
            fontSize: Math.round(size * 0.42),
            lineHeight: Math.round(size * 0.58),
          }}
        >
          {(Array.from(name.trim())[0] ?? '').toUpperCase()}
        </Txt>
      )}
    </View>
  );
}

/** The TipMe logo, its two parts coloured for the ground it's on (components/brand.tsx on the web). */
export function Wordmark({
  height = 32,
  ink,
  accent,
}: {
  height?: number;
  ink?: string;
  accent?: string;
}) {
  const t = useTheme();
  const size = { width: (height * 1383) / 380, height };
  // `--logo-accent` in dashboard-redesign.css: on purple the heart is black.
  const heart =
    accent ??
    (t.look === 'purple'
      ? BRAND.black
      : t.look === 'dark'
        ? '#a374ff'
        : BRAND.purple);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="TipMe"
      style={size}
    >
      <Image
        source={require('../../assets/brand/wordmark-ink.png')}
        tintColor={ink ?? t.ink}
        contentFit="contain"
        style={StyleSheet.absoluteFill}
      />
      <Image
        source={require('../../assets/brand/wordmark-accent.png')}
        tintColor={heart}
        contentFit="contain"
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  mid: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
});
