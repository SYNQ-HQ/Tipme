import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { styleLabel } from '@/lib/poster-qr';
import { groupDesigns } from '@/lib/qr-groups';
import { frameCss, QR_STYLES } from '@/lib/qr-render';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { Icon } from '~/ui/icon';
import { buzz, Press } from '~/ui/press';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Sample, sample, SIDE, Thumb } from './sample';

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
