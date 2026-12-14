'use client';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  FREE_QR_STYLES,
  type MyProfile,
  type QrArtCatalogue,
  type QrArtItem,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { interfaceFont, interfaceFontWhenReady } from '@/lib/brand-font';
import { enterFullscreen } from '@/lib/poster-qr';
import { drawQrCard } from '@/lib/qr-card';
import { styleById } from '@/lib/qr-render';
import { track } from '@/lib/analytics';
import { apiFetch } from '@/lib/session-client';
import { fetchArt, useArtImage } from '@/lib/qr-art-client';

// My QR's state, reads and requests, shared by today's page (qr-studio.tsx) and the poster My QR
// behind dashboard_poster (plan 2026-12-13-dashboard-qr-fidelity). Moved out of QrStudio as it was:
// this is the only place that draws the code, reads the designs or saves a style.

const noSubscription = () => () => undefined;
export const isFree = (id: string) =>
  (FREE_QR_STYLES as readonly string[]).includes(id);

/** Everything the QR screen shows and does; today's page and the poster only draw it. */
export function useQr() {
  const id = useId();
  const { profile, setProfile } = useRecipient();
  const origin = useSyncExternalStore(
    noSubscription,
    () => location.origin,
    () => '',
  );
  const link = `${origin}/@${profile.handle}`;
  // The code carries a QR tag so scans can be counted (PR-009); the printed text stays plain.
  const url = `${link}?src=qr`;
  const label = link.replace(/^https?:\/\//, '');
  // The choice shows at once; the saved profile catches up (and wins back if saving fails).
  const [chosen, setChosen] = useState<string | null>(null);
  const pro = profile.plan === 'pro';
  const [designs, setDesigns] = useState<QrArtItem[] | null>(null);
  const [designsFailed, setDesignsFailed] = useState(false);
  // A thumbnail whose picture didn't load is left out, never shown as a broken image (UI audit).
  const [brokenThumbs, setBrokenThumbs] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // A design a Free page is only looking at: it is never saved, and never printed.
  const [looking, setLooking] = useState<string | null>(null);
  const current = chosen ?? profile.qrStyle;
  const viewing = looking ?? current;
  const isArt = !isFree(viewing);
  // The list may not have loaded yet (or may have failed): the saved design still shows.
  const design: QrArtItem | null = !isArt
    ? null
    : (designs?.find((item) => item.id === viewing) ?? {
        id: viewing as QrArtItem['id'],
        name: viewing.charAt(0).toUpperCase() + viewing.slice(1),
        kind: 'style',
        locked: !pro,
        thumb: '',
        note: null,
      });
  const style = styleById(isFree(current) ? current : 'purple');
  // A plan change (staff turning Pro on, a live update) draws it again, without a reload.
  const art = useArtImage(design ? design.id : null, 1024, profile.plan);
  // What the API actually drew wins over what this page last believed about its plan.
  const previewing =
    design !== null && (art.ready ? art.preview : design.locked);
  const preview = useRef<HTMLCanvasElement>(null);
  const big = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  // The full screen view is showing (browser full screen or, where that is missing, the overlay).
  const [fullOpen, setFullOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const wake = useRef<{ release(): Promise<void> } | null>(null);
  const [saved, setSaved] = useState('');
  // The card is lettered in the page's own font once it has loaded (Arial if it never does).
  const [font, setFont] = useState<{ family?: string } | null>(null);
  useEffect(() => {
    let live = true;
    void interfaceFont().then((family) => {
      if (!live) return;
      setFont({ family });
      // A slow font: the card is drawn in Arial now and redrawn in the page's font once it arrives.
      if (!family)
        void interfaceFontWhenReady().then((late) => {
          if (live && late) setFont({ family: late });
        });
    });
    return () => {
      live = false;
    };
  }, []);

  const freeView = design === null;
  useEffect(() => {
    if (!origin || !preview.current || !font) return;
    drawQrCard(preview.current, {
      url,
      label,
      name: profile.displayName,
      style,
      size: 720,
      fontFamily: font.family,
    });
  }, [origin, url, label, profile.displayName, style, freeView, font]);

  useEffect(() => {
    let live = true;
    void apiFetch<QrArtCatalogue>('/v1/me/qr-art').then((result) => {
      if (!live) return;
      if (result.ok) setDesigns(result.data.items);
      else setDesignsFailed(true);
    });
    return () => {
      live = false;
    };
    // Again when the plan changes: which designs are locked comes from this list.
  }, [pro]);

  const pick = (styleId: string) => {
    if (isFree(styleId) || pro) {
      setLooking(null);
      void choose(styleId);
      return;
    }
    // Said in the always-present status line, so a screen reader hears it too.
    const name =
      designs?.find((item) => item.id === styleId)?.name ?? 'This design';
    setSaved(
      `${name} is a Pro design. This is a preview, and printing needs Pro.`,
    );
    setLooking(styleId);
  };

  const choose = async (styleId: string) => {
    setChosen(styleId);
    setSaved('');
    const result = await apiFetch<MyProfile>('/v1/me/profile', {
      method: 'PATCH',
      body: { qrStyle: styleId },
    });
    if (result.ok) {
      setProfile(result.data);
      setSaved('Style saved');
    } else if (result.code === 'QR_DESIGN_PRO_REQUIRED') {
      // The plan changed under an open page: show what is true, as a preview.
      setChosen(null);
      setLooking(styleId);
      setSaved(
        'Saving a Pro design is part of TipMe Pro, and this page is on the Free plan. You can still preview it.',
      );
    } else {
      setChosen(null);
      setSaved('We couldn’t save the style. Please try again.');
    }
  };

  const downloadDesign = async () => {
    if (!design) return;
    const result = await fetchArt(design.id, 1400);
    if ('error' in result) {
      setSaved(result.error);
      return;
    }
    if (result.preview) {
      // The page lost Pro since this screen loaded: nothing real to save.
      setLooking(design.id);
      setSaved(
        'This page is on the Free plan now, so this design is only a preview.',
      );
      return;
    }
    const download = document.createElement('a');
    download.href = URL.createObjectURL(result.blob);
    download.download = `tipme-${profile.handle}-${design.id}.png`;
    download.click();
    track('qr_downloaded', { surface: 'qr' });
    setTimeout(() => URL.revokeObjectURL(download.href), 1000);
  };

  const share = async () => {
    const canvas = document.createElement('canvas');
    drawQrCard(canvas, {
      url,
      label,
      name: profile.displayName,
      style,
      size: 1080,
      fontFamily: font?.family,
    });
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    if (!blob) return;
    const name = `tipme-${profile.handle}.png`;
    const file = new File([blob], name, { type: 'image/png' });
    if (
      typeof navigator.share === 'function' &&
      navigator.canShare?.({ files: [file] })
    ) {
      try {
        await navigator.share({
          files: [file],
          title: `Tip ${profile.displayName} on TipMe`,
          url: link,
        });
        track('recipient_shared_link', { surface: 'qr' });
      } catch {
        // Closed the share sheet.
      }
      return;
    }
    const download = document.createElement('a');
    download.href = URL.createObjectURL(blob);
    download.download = name;
    download.click();
    track('qr_downloaded', { surface: 'qr' });
    setTimeout(() => URL.revokeObjectURL(download.href), 1000);
  };

  const fullScreen = async () => {
    if (!stage.current || (design && !art.ready)) return;
    if (!design && big.current)
      drawQrCard(big.current, {
        url,
        label,
        name: profile.displayName,
        style,
        size: 1200,
        fontFamily: font?.family,
      });
    opener.current = document.activeElement as HTMLElement | null;
    setFullOpen(true);
    // Real full screen where the browser has it; otherwise (iPhone Safari) the on-page overlay.
    await enterFullscreen(stage.current);
    // Keep the screen on while someone scans, where the browser allows it.
    const lock = await (
      navigator as Navigator & {
        wakeLock?: {
          request(type: 'screen'): Promise<{ release(): Promise<void> }>;
        };
      }
    ).wakeLock
      ?.request('screen')
      .catch(() => undefined);
    wake.current = lock ?? null;
  };

  // Leaving real full screen resets focus to the page after the effect has already run, so
  // the opener takes it back once the exit has settled.
  const refocusOpener = () => {
    requestAnimationFrame(() => opener.current?.focus());
  };
  const closeFullScreen = () => {
    setFullOpen(false);
    void wake.current?.release().catch(() => undefined);
    wake.current = null;
    if (document.fullscreenElement)
      void document
        .exitFullscreen()
        .catch(() => undefined)
        .then(refocusOpener);
    else refocusOpener();
  };
  // The browser's own Escape ends real full screen: the view closes with it.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) {
        setFullOpen(false);
        requestAnimationFrame(() => opener.current?.focus());
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  return {
    id,
    profile,
    link,
    label,
    pro,
    designs,
    designsFailed,
    brokenThumbs,
    setBrokenThumbs,
    looking,
    setLooking,
    current,
    viewing,
    design,
    style,
    art,
    previewing,
    preview,
    big,
    stage,
    saved,
    setSaved,
    pick,
    downloadDesign,
    share,
    fullScreen,
    fullOpen,
    opener,
    closeFullScreen,
  };
}
