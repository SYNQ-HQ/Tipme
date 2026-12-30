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

interface Of {
  /** Over the code: what it does. */
  top: string;
  /** Under it: whom, or where. */
  foot: string;
  /** Smaller, under that. */
  under?: string;
  url: string;
  /** What is sent with the picture, when it isn't `url` itself. */
  link?: string;
  /** For a screen reader. */
  label: string;
  file: string;
}

/** A code on its purple card, and that card sent as a picture from wherever the page has its button. */
export function useCodeCard({
  top,
  foot,
  under,
  url,
  link = url,
  label,
  file,
}: Of) {
  const viewRef = useRef<ViewHandle>(null);
  const [busy, setBusy] = useState(false);
  const share = async () => {
    if (busy) return;
    setBusy(true);
    const how = await sendPicture(viewRef, { file, save: false, link });
    setBusy(false);
    if (how === 'failed') say(PICTURE_FAILED);
  };
  const draw = (side: number, square = false) => (
    <View style={[styles.card, square ? null : styles.round]}>
      <Txt kind="lead" color={BRAND.white} center maxFontSizeMultiplier={1.3}>
        {top}
      </Txt>
      <View style={[styles.white, { borderRadius: side * 0.1 }]}>
        <PlaceCode text={url} side={side} label={label} />
      </View>
      <View>
        <Txt
          weight={600}
          color={BRAND.white}
          center
          maxFontSizeMultiplier={1.3}
        >
          {foot}
        </Txt>
        {under && (
          <Txt
            kind="small"
            color={BRAND.white}
            center
            maxFontSizeMultiplier={1.3}
          >
            {under}
          </Txt>
        )}
      </View>
    </View>
  );
  return {
    busy,
    share,
    card: (
      <>
        {draw(236)}
        <OutOfSight>
          <View
            ref={viewRef}
            collapsable={false}
            style={{ width: PICTURE_SIDE }}
          >
            {draw(PICTURE_SIDE * 0.7, true)}
          </View>
        </OutOfSight>
      </>
    ),
  };
}

/** The card with its button under it. */
export function CodeCard(of: Of) {
  const { card, busy, share } = useCodeCard(of);
  return (
    <>
      {card}
      <Button
        full
        kind="purple"
        label="Share"
        busy={busy}
        onPress={() => void share()}
      />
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
