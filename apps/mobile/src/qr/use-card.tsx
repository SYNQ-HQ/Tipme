import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { qrFileName } from '@/lib/poster-qr';
import { paperCard } from '@/lib/qr-paper';
import { cardColourNow } from '@/lib/redesign-qr';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { useTheme } from '~/ui/theme';
import { copyLink, say } from '~/ui/toast';
import { CodePicture, SquareCard, useCodeWait } from './card';
import {
  PICTURE_FAILED,
  PICTURE_SIDE,
  sendPicture,
  type ViewHandle,
  keptWords,
} from './files';

/** What My QR and a campaign's own QR code share: the card's colour, saving, sharing and copying. */
export function useQrCard(model: QrModel) {
  const { profile, previewing, target } = model;
  const { look } = useTheme();
  const colour = cardColourNow(model.cardColour, look);
  const card = paperCard(colour);
  const wait = useCodeWait(model);
  const [sending, setSending] = useState(false);
  const view = useRef<ViewHandle>(null);
  const ready = wait === null && !previewing;

  const send = async (save: boolean) => {
    if (sending || !ready) return;
    setSending(true);
    const how = await sendPicture(view, {
      file: qrFileName(profile.handle, target, 'png'),
      save,
      link: model.link,
    });
    setSending(false);
    if (how === 'failed') say(PICTURE_FAILED);
    const kept = keptWords(how);
    if (kept) say(kept);
  };
  return {
    look,
    colour,
    card,
    wait,
    sending,
    send,
    copy: () => copyLink(model.link),
    /** The card as it is saved and shared, drawn where nobody sees it. */
    picture: ready && (
      <OutOfSight>
        <View ref={view} collapsable={false}>
          <SquareCard
            flat
            side={PICTURE_SIDE}
            card={card}
            handle={profile.handle}
            lettered={model.lettered}
          >
            {(side) => <CodePicture model={model} side={side} />}
          </SquareCard>
        </View>
      </OutOfSight>
    ),
  };
}

export const OutOfSight = ({ children }: { children: ReactNode }) => (
  <View
    style={styles.away}
    pointerEvents="none"
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
  >
    {children}
  </View>
);

const styles = StyleSheet.create({
  away: { position: 'absolute', left: -4000, top: 0 },
});
