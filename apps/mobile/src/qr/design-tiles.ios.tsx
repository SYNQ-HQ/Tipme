import { StyleSheet, View } from 'react-native';
import { styleLabel } from '@/lib/poster-qr';
import { groupDesigns, waitingDesigns } from '@/lib/qr-groups';
import { frameCss, QR_STYLES } from '@/lib/qr-render';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { Bone } from '~/ui/parts';
import { SIDE, Tile, TileRow } from '~/ui/tiles';
import { Sample, sample, Thumb } from './sample';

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
      <TileRow name="Free">
        {QR_STYLES.map((option) => (
          <Tile
            key={option.id}
            name={option.name}
            label={styleLabel(option.name, false)}
            picked={viewing === option.id}
            onPick={() => onPick(option.id)}
            ground={frameCss(option.frame)}
          >
            <Sample xml={sample(option.id)} side={SIDE} />
          </Tile>
        ))}
      </TileRow>
      {!designsFailed &&
        groupDesigns(designs ?? waitingDesigns(pro)).map((group) => (
          <TileRow key={group.id} name={`${group.legend}, Pro`}>
            {group.items.map((option) =>
              designs ? (
                <Tile
                  key={option.id}
                  name={option.name}
                  label={styleLabel(option.name, option.locked)}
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
          </TileRow>
        ))}
    </>
  );
}

const styles = StyleSheet.create({
  tile: { width: SIDE + 10, alignItems: 'center' },
});
