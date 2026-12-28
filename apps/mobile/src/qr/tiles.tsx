import { Image } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { styleLabel } from '@/lib/poster-qr';
import { groupDesigns } from '@/lib/qr-groups';
import { paperCode, paperCodeSvg } from '@/lib/qr-paper';
import { frameCss, QR_STYLES } from '@/lib/qr-render';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { Icon } from '~/ui/icon';
import { buzz, Press } from '~/ui/press';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { thumbAt } from './art';

const SIDE = 88;
/** A made-up code, small: only to show a style. */
const sample = (style: string, colour: 'black' | null = null) =>
  paperCodeSvg('tipme', paperCode(style, colour));

/** Every design, a row to swipe for each kind. Tapping one shows it at once. */
export function Styles({ model }: { model: QrModel }) {
  const { designs, viewing, pick, pro } = model;
  return (
    <>
      <Group name="Free styles">
        {QR_STYLES.map((option) => (
          <Tile
            key={option.id}
            name={option.name}
            picked={viewing === option.id}
            onPick={() => pick(option.id)}
            ground={frameCss(option.frame)}
          >
            <Sample xml={sample(option.id)} />
          </Tile>
        ))}
      </Group>
      {designs &&
        groupDesigns(designs).map((group) => (
          <Group key={group.id} name={group.legend} pro={!pro}>
            {group.items.map((option) => (
              <Tile
                key={option.id}
                name={option.name}
                locked={option.locked}
                picked={viewing === option.id}
                onPick={() => pick(option.id)}
              >
                <Thumb path={option.thumb} />
              </Tile>
            ))}
          </Group>
        ))}
    </>
  );
}

const Sample = ({ xml }: { xml: string }) => (
  <View style={styles.sample}>
    <SvgXml xml={xml} width={SIDE * 0.7} height={SIDE * 0.7} />
  </View>
);

function Thumb({ path }: { path: string }) {
  const [address, setAddress] = useState<string | null | undefined>();
  useEffect(() => {
    let live = true;
    void thumbAt(path).then((found) => live && setAddress(found));
    return () => {
      live = false;
    };
  }, [path]);
  if (address === undefined) return null;
  // No picture of it (the photo mosaic before there is a photo): a plain code, faint.
  if (address === null)
    return (
      <View style={styles.none}>
        <Sample xml={sample('clean', 'black')} />
      </View>
    );
  return <Image source={{ uri: address }} style={styles.fill} />;
}

function Group({
  name,
  pro = false,
  children,
}: {
  name: string;
  /** These need Pro, and the page is on Free. */
  pro?: boolean;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <>
      <View style={styles.name}>
        <Part>{name}</Part>
        {pro && (
          <View style={[styles.pro, { backgroundColor: t.sheetTile }]}>
            <Txt kind="label" weight={700} color={t.sheetInk}>
              Pro
            </Txt>
          </View>
        )}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="radiogroup"
        accessibilityLabel={name}
        style={styles.row}
        contentContainerStyle={styles.tiles}
      >
        {children}
      </ScrollView>
    </>
  );
}

/** The name of one part of a white panel. */
export function Part({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Txt weight={700} color={t.sheetInk} accessibilityRole="header">
      {children}
    </Txt>
  );
}

function Tile({
  name,
  locked = false,
  picked,
  onPick,
  ground = BRAND.white,
  children,
}: {
  name: string;
  locked?: boolean;
  picked: boolean;
  onPick: () => void;
  ground?: string;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Press
      accessibilityRole="radio"
      accessibilityState={{ checked: picked }}
      accessibilityLabel={styleLabel(name, locked)}
      onPress={() => {
        if (!picked) buzz.step();
        onPick();
      }}
      style={styles.tile}
    >
      <View
        style={[
          styles.ring,
          {
            borderColor: picked
              ? t.look === 'dark'
                ? BRAND.pale
                : BRAND.purple
              : 'transparent',
          },
        ]}
      >
        <View style={[styles.picture, { backgroundColor: ground }]}>
          {children}
          {locked && (
            <View style={styles.lock}>
              <Icon name="lock" color={BRAND.white} size={13} width={2.5} />
            </View>
          )}
        </View>
      </View>
      <Txt
        kind="label"
        weight={700}
        color={t.sheetInk}
        center
        maxFontSizeMultiplier={1.4}
      >
        {name}
      </Txt>
    </Press>
  );
}

const styles = StyleSheet.create({
  name: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 22,
  },
  pro: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  row: { marginHorizontal: -24, marginTop: 4, flexGrow: 0 },
  tiles: { gap: 4, paddingHorizontal: 18, paddingVertical: 4 },
  tile: { width: SIDE + 12, alignItems: 'center', gap: 3 },
  ring: { padding: 3, borderWidth: 3, borderRadius: 20 },
  picture: {
    width: SIDE,
    height: SIDE,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#0000002e',
  },
  sample: { borderRadius: 8, overflow: 'hidden' },
  none: { opacity: 0.3 },
  fill: { width: '100%', height: '100%' },
  lock: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND.black,
  },
});
