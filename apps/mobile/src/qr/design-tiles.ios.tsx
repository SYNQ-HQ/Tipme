import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { styleLabel } from '@/lib/poster-qr';
import { groupDesigns, waitingDesigns } from '@/lib/qr-groups';
import { frameCss, QR_STYLES } from '@/lib/qr-render';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { Bone } from '~/ui/parts';
import { buzz, Press } from '~/ui/press';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Sample, sample, Thumb } from './sample';

const SIDE = 84;

/** Every design, a row to swipe for each kind. Touching one shows it on the code above. */
export function Styles({
  model,
  onPick,
}: {
  model: QrModel;
  onPick: (style: string) => void;
}) {
  const { designs, designsFailed, viewing, pro } = model;
  return (
    <>
      <Row name="Free">
        {QR_STYLES.map((option) => (
          <Tile
            key={option.id}
            name={option.name}
            picked={viewing === option.id}
            onPick={() => onPick(option.id)}
            ground={frameCss(option.frame)}
          >
            <Sample xml={sample(option.id)} side={SIDE} />
          </Tile>
        ))}
      </Row>
      {!designsFailed &&
        groupDesigns(designs ?? waitingDesigns(pro)).map((group) => (
          <Row key={group.id} name={`${group.legend}, Pro`}>
            {group.items.map((option) =>
              designs ? (
                <Tile
                  key={option.id}
                  name={option.name}
                  locked={option.locked}
                  picked={viewing === option.id}
                  onPick={() => onPick(option.id)}
                >
                  <Thumb path={option.thumb} side={SIDE} />
                </Tile>
              ) : (
                <View key={option.id} style={styles.tile}>
                  <Bone height={SIDE + 10} width={SIDE + 10} />
                </View>
              ),
            )}
          </Row>
        ))}
    </>
  );
}

function Row({ name, children }: { name: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.part}>
      <Txt
        kind="small"
        weight={600}
        color={t.cardQuiet}
        accessibilityRole="header"
      >
        {name}
      </Txt>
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
    </View>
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
        style={[styles.ring, { borderColor: picked ? t.link : 'transparent' }]}
      >
        <View style={[styles.picture, { backgroundColor: ground }]}>
          {children}
        </View>
      </View>
      <Txt
        kind="tiny"
        color={t.cardInk}
        center
        numberOfLines={2}
        maxFontSizeMultiplier={1.4}
      >
        {name}
      </Txt>
    </Press>
  );
}

const styles = StyleSheet.create({
  part: { gap: 4, marginTop: 14 },
  row: { marginHorizontal: -16, flexGrow: 0 },
  tiles: { gap: 2, paddingHorizontal: 11, paddingVertical: 2 },
  tile: { width: SIDE + 10, alignItems: 'center', gap: 2 },
  ring: { padding: 2.5, borderWidth: 2.5, borderRadius: 23 },
  picture: {
    width: SIDE,
    height: SIDE,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 18,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#0000002e',
  },
});
