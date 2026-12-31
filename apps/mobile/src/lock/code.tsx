import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useRecipient } from '@/components/account/recipient-context';
import { PAGE_LINK } from '@/lib/poster-qr';
import { useCodeSide, WhitePage } from '~/qr/full-screen';
import { useQr } from '~/swaps/app/dashboard/qr/use-qr';
import { CODE, useLock } from './lock';

// "Show my QR" on the locked page (ADR-0025): the code is public, and a phone on a counter must show it without
// opening anything. So it is kept here as it was last drawn, and nothing is read for it then.

/** What the code looked like, and how. */
interface Kept {
  look: string;
  handle: string;
  label: string;
  /** A free style is drawn by the phone; a Pro design is a picture. */
  svg?: string;
  picture?: string;
}
export const keptCode = (): Kept | null =>
  JSON.parse(localStorage.getItem(CODE) ?? 'null') as Kept | null;

/** Keeps it true while there is a lock: drawn again only when its look changed. */
export function KeepCode() {
  const { on } = useLock();
  const { handle, plan, qrStyle, qrCodeColour } = useRecipient().profile;
  const look = JSON.stringify([handle, plan, qrStyle, qrCodeColour ?? null]);
  const [has, setHas] = useState(() => keptCode()?.look);
  if (!on || has === look) return null;
  return <Drawn key={look} look={look} onKept={() => setHas(look)} />;
}

function Drawn({ look, onKept }: { look: string; onKept: () => void }) {
  const { design, art, previewing, paper, label, profile } = useQr({
    only: PAGE_LINK,
    artSize: 512,
  });
  // One that is only looked at doesn't open their page.
  const picture = design && art.ready && !previewing ? art.url : null;
  const svg = design ? undefined : paper.svg;
  const { handle } = profile;
  useEffect(() => {
    if (!svg && !picture) return;
    const code = { look, handle, label, svg, picture } satisfies Omit<
      Kept,
      'picture'
    > & { picture: string | null };
    localStorage.setItem(CODE, JSON.stringify(code));
    onKept();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once it is drawn
  }, [svg, picture]);
  return null;
}

/** The code on white, over the locked page. */
export function LockedCode({
  code,
  onClose,
}: {
  code: Kept;
  onClose: () => void;
}) {
  const side = useCodeSide();
  return (
    <WhitePage handle={code.handle} onClose={onClose}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`QR code for ${code.label}`}
        style={[styles.code, { width: side, height: side }]}
      >
        {code.svg ? (
          <SvgXml xml={code.svg} width={side} height={side} />
        ) : (
          <Image source={{ uri: code.picture }} style={styles.fill} />
        )}
      </View>
    </WhitePage>
  );
}

const styles = StyleSheet.create({
  code: { overflow: 'hidden', backgroundColor: '#ffffff' },
  fill: { width: '100%', height: '100%' },
});
