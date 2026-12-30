import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  PICTURE_FAILED,
  PICTURE_SIDE,
  sendPicture,
  type ViewHandle,
} from '~/qr/files';
import { OutOfSight } from '~/qr/use-card';
import { Button } from '~/ui/press';
import { BRAND, RADIUS } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { PlaceCode } from './sign-picture';

/** A code on its purple card, and that card shared as a picture. */
export function CodeCard({
  top,
  foot,
  url,
  label,
  file,
}: {
  /** Over the code: whom it tips. */
  top: string;
  /** Under it: where. */
  foot: string;
  url: string;
  /** For a screen reader. */
  label: string;
  file: string;
}) {
  const view = useRef<ViewHandle>(null);
  const [busy, setBusy] = useState(false);
  const share = async () => {
    if (busy) return;
    setBusy(true);
    const how = await sendPicture(view, { file, save: false, link: url });
    setBusy(false);
    if (how === 'failed') say(PICTURE_FAILED);
  };
  const card = (side: number, square = false) => (
    <View style={[styles.card, square ? null : styles.round]}>
      <Txt kind="lead" color={BRAND.white} center maxFontSizeMultiplier={1.3}>
        {top}
      </Txt>
      <View style={[styles.white, { borderRadius: side * 0.1 }]}>
        <PlaceCode text={url} side={side} label={label} />
      </View>
      <Txt weight={600} color={BRAND.white} center maxFontSizeMultiplier={1.3}>
        {foot}
      </Txt>
    </View>
  );
  return (
    <>
      {card(236)}
      <Button
        full
        kind="purple"
        label="Share"
        busy={busy}
        onPress={() => void share()}
      />
      <OutOfSight>
        <View ref={view} collapsable={false} style={{ width: PICTURE_SIDE }}>
          {card(PICTURE_SIDE * 0.7, true)}
        </View>
      </OutOfSight>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: 14,
    paddingVertical: 24,
    paddingHorizontal: 20,
    backgroundColor: BRAND.purple,
  },
  round: {
    marginBottom: 16,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  // The white around it is part of the code: without it a camera can't find its edges on purple.
  white: { padding: 12, backgroundColor: '#ffffff', borderCurve: 'continuous' },
});
