import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { paperCode, paperCodeSvg } from '@/lib/qr-paper';
import { thumbAt } from './art';

export const SIDE = 88;
/** A made-up code, small: only to show a style. */
export const sample = (style: string, colour: 'black' | null = null) =>
  paperCodeSvg('tipme', paperCode(style, colour));

export const Sample = ({
  xml,
  side = SIDE,
}: {
  xml: string;
  side?: number;
}) => (
  <View style={styles.sample}>
    <SvgXml xml={xml} width={side * 0.7} height={side * 0.7} />
  </View>
);

export function Thumb({ path, side }: { path: string; side?: number }) {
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
        <Sample xml={sample('clean', 'black')} side={side} />
      </View>
    );
  return <Image source={{ uri: address }} style={styles.fill} />;
}

const styles = StyleSheet.create({
  sample: { borderRadius: 8, overflow: 'hidden' },
  none: { opacity: 0.3 },
  fill: { width: '100%', height: '100%' },
});
