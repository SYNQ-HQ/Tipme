import type { Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useRecipient } from '@/components/account/recipient-context';
import { paperCode, paperCodeSvg } from '@/lib/qr-paper';
import type { ViewHandle } from './files';

/** A QR code of one link by itself, in the look their page's own code has, on its white square. */
export function LinkCode({
  link,
  side,
  flat = false,
  ref,
}: {
  link: string;
  side: number;
  /** Square corners: the saved picture. */
  flat?: boolean;
  ref?: Ref<ViewHandle>;
}) {
  const { profile } = useRecipient();
  const svg = paperCodeSvg(
    link,
    paperCode(profile.qrStyle, profile.qrCodeColour ?? null),
  );
  return (
    <View
      ref={ref}
      collapsable={false}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`QR code for ${link}`}
      style={[
        styles.square,
        { width: side, height: side, padding: side * 0.05 },
        flat ? null : { borderRadius: side * 0.12 },
      ]}
    >
      <SvgXml xml={svg} width={side * 0.9} height={side * 0.9} />
    </View>
  );
}

const styles = StyleSheet.create({
  square: {
    backgroundColor: '#ffffff',
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
});
