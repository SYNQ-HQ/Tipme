import { captureRef } from 'react-native-view-shot';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { AppState, PixelRatio, StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useRecipient } from '@/components/account/recipient-context';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { useLiveEvents } from '@/components/live/live-provider';
import { PAGE_LINK } from '@/lib/poster-qr';
import { widgets } from '~/native/widgets';
import type { ViewHandle } from '~/qr/files';
import { OutOfSight } from '~/qr/use-card';
import { useQr } from '~/swaps/app/dashboard/qr/use-qr';

/** How the code looked that they have now. */
const KEY = 'tipme.widget-code';
/** Three times what the smallest of them is across. */
const PIXELS = 512;
const SIDE = PIXELS / PixelRatio.get();

/** Signed out: they have nothing of this person's. */
export const forgetWidgets = (): void => {
  localStorage.removeItem(KEY);
  void widgets.forget().catch(() => undefined);
};

/**
 * Keeps the Home Screen's widgets true (ADR-0023): the day is read for them as TipMe opens, as money comes, and
 * as the person leaves for the screen they are on.
 */
export function Widgets() {
  const { handle, plan, qrStyle, qrCodeColour } = useRecipient().profile;
  const hidden = useAmountsHidden();
  const read = useCallback(
    () => widgets.refresh(hidden).catch(() => undefined),
    [hidden],
  );
  useEffect(() => void read(), [read]);
  // Whatever it missed while it was away, leaving reads again.
  useLiveEvents(['tips.changed'], read, { resync: false });
  useEffect(() => {
    const left = AppState.addEventListener('change', (now) => {
      if (now === 'background') void read();
    });
    return () => left.remove();
  }, [read]);
  const look = JSON.stringify([handle, plan, qrStyle, qrCodeColour ?? null]);
  const [has, setHas] = useState(() => localStorage.getItem(KEY));
  if (has === look) return null;
  return (
    <Code
      key={look}
      onKept={() => {
        localStorage.setItem(KEY, look);
        setHas(look);
      }}
    />
  );
}

/** TipMe may still be opening: the phone has nothing to photograph until it has put the drawing down. */
async function photograph(view: RefObject<ViewHandle | null>, tries = 5) {
  await new Promise((go) => setTimeout(go, 1000));
  try {
    return await captureRef(view, {
      format: 'png',
      width: SIDE,
      height: SIDE,
      useRenderInContext: true,
    });
  } catch (error) {
    if (tries === 1) throw error;
    return photograph(view, tries - 1);
  }
}

/** Their code, drawn where nobody sees it, and handed over once. */
function Code({ onKept }: { onKept: () => void }) {
  const { design, art, previewing, paper } = useQr({
    only: PAGE_LINK,
    artSize: PIXELS,
  });
  const view = useRef<ViewHandle>(null);
  const kept = useRef(onKept);
  useEffect(() => {
    kept.current = onKept;
  });
  // A Pro design is a picture already; one drawn for looking at only doesn't open their page.
  const picture = design ? (art.ready && !previewing ? art.url : null) : null;
  const drawn = !design;
  useEffect(() => {
    if (!drawn && !picture) return;
    let live = true;
    void (async () => {
      const taken = picture ?? (await photograph(view));
      if (!live) return;
      await widgets.code(taken);
      if (live) kept.current();
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [drawn, picture]);
  return drawn ? (
    <OutOfSight>
      <View ref={view} collapsable={false} style={styles.paper}>
        <SvgXml xml={paper.svg} width={SIDE} height={SIDE} />
      </View>
    </OutOfSight>
  ) : null;
}

const styles = StyleSheet.create({
  paper: { width: SIDE, height: SIDE, backgroundColor: '#ffffff' },
});
