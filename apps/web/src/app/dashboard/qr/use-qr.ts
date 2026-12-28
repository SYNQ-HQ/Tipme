'use client';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  FREE_QR_STYLES,
  type CampaignList,
  type MyProfile,
  type QrArtCatalogue,
  type QrArtItem,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { interfaceFont, interfaceFontWhenReady } from '@/lib/brand-font';
import {
  enterFullscreen,
  PAGE_LINK,
  qrFileName,
  qrTarget,
  qrTargets,
} from '@/lib/poster-qr';
import { drawPaperCard, drawQrCard } from '@/lib/qr-card';
import { paperCard, paperCode, paperCodeSvg } from '@/lib/qr-paper';
import { applyLook, type CardColour, type CodeColour } from '@/lib/qr-look';
import { qrSvg } from '@/lib/qr-svg';
import { styleById } from '@/lib/qr-render';
import { trackOwnPage } from '@/lib/analytics';
import { hasAvatar } from '@/lib/avatar-source';
import { apiFetch } from '@/lib/session-client';
import { fetchArt, useArtImage } from '@/lib/qr-art-client';
import { waitingDesigns } from '@/lib/qr-groups';

// My QR's state, reads and requests, shared by today's page (qr-studio.tsx) and the poster My QR
// behind dashboard_poster (plan 2026-12-13-dashboard-qr-fidelity). Moved out of QrStudio as it was:
// this is the only place that draws the code, reads the designs or saves a style.

const noSubscription = () => () => undefined;
export const isFree = (id: string) =>
  (FREE_QR_STYLES as readonly string[]).includes(id);

/**
 * Everything the QR screen shows and does; today's page and the poster only draw it.
 * `extras` is the poster's (13 Dec 2026 follow-up): one code per campaign, the saved colours and
 * lettering switch, and the vector file. Without it the hook is exactly today's, so today's page
 * ignores a look saved from the poster.
 */
export function useQr({
  extras = false,
  start = PAGE_LINK,
  only,
  artSize = 1024,
}: {
  extras?: boolean;
  /** The link chosen first: a campaign's ending, when a campaign opened the screen (the redesign). */
  start?: string;
  /** The one campaign this code is for, already loaded by the caller: no list, no choice. */
  only?: string;
  /** How sharp a Pro design is drawn, in pixels across. */
  artSize?: number;
} = {}) {
  const id = useId();
  const { profile, setProfile } = useRecipient();
  const origin = useSyncExternalStore(
    noSubscription,
    () => location.origin,
    () => '',
  );
  // Which link the code leads to: the page, or one of its campaigns (poster only).
  const [which, setWhich] = useState<string>(start);
  const [campaigns, setCampaigns] = useState<CampaignList['campaigns'] | null>(
    null,
  );
  const [campaignsFailed, setCampaignsFailed] = useState(false);
  useEffect(() => {
    if (!extras || only) return;
    let live = true;
    void apiFetch<CampaignList>('/v1/me/campaigns').then((result) => {
      if (!live) return;
      if (result.ok) setCampaigns(result.data.campaigns);
      else setCampaignsFailed(true);
    });
    return () => {
      live = false;
    };
  }, [extras, only]);
  const targets = qrTargets(campaigns);
  // A campaign that never loaded (or is gone) is the page link: never a dead link on a card. A
  // stopped one stays a choice: its link still opens the page.
  const target =
    only ?? (targets.some((t) => t.id === which) ? which : PAGE_LINK);
  // A campaign asked for by address: until the list answers, the code shown would be the page's.
  const asked = start !== PAGE_LINK && which === start && target === PAGE_LINK;
  const finding = asked && campaigns === null && !campaignsFailed;
  const notFound = asked && !finding;
  // The code carries a QR tag so scans can be counted (PR-009); the printed text stays plain.
  const { link, url, label } = qrTarget(origin, profile.handle, target);
  // The choice shows at once; the saved profile catches up (and wins back if saving fails).
  const [chosen, setChosen] = useState<string | null>(null);
  const pro = profile.plan === 'pro';
  // Asked again: the list of designs, and a design that didn't draw (the redesign's Try again).
  const [listTries, setListTries] = useState(0);
  const [artTries, setArtTries] = useState(0);
  const [designs, setDesigns] = useState<QrArtItem[] | null>(null);
  const [designsFailed, setDesignsFailed] = useState(false);
  // Until the list arrives each design keeps its place, blank; if it can't be loaded, none do.
  const waiting = designs === null && !designsFailed;
  const listed = useMemo(
    () => designs ?? (waiting ? waitingDesigns(pro) : []),
    [designs, waiting, pro],
  );
  // A thumbnail whose picture didn't load is left out, never shown as a broken image (UI audit). The
  // photo mosaic of someone with no photo has none, so it is never asked for.
  const [brokenThumbs, setBrokenThumbs] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        profile.avatarPath !== undefined && !hasAvatar(profile.avatarPath)
          ? ['mosaic']
          : [],
      ),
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
  // The saved look (colours, lettering) shows at once; the saved profile catches up.
  const [lookDraft, setLookDraft] = useState<{
    codeColour?: CodeColour | null;
    cardColour?: CardColour | null;
    showHandle?: boolean;
  }>({});
  const codeColour = extras
    ? lookDraft.codeColour !== undefined
      ? lookDraft.codeColour
      : (profile.qrCodeColour ?? null)
    : null;
  const cardColour = extras
    ? lookDraft.cardColour !== undefined
      ? lookDraft.cardColour
      : (profile.qrCardColour ?? null)
    : null;
  const lettered = extras
    ? lookDraft.showHandle !== undefined
      ? lookDraft.showHandle
      : (profile.qrShowHandle ?? true)
    : true;
  const style = useMemo(
    () =>
      applyLook(styleById(isFree(current) ? current : 'purple'), {
        codeColour,
        cardColour,
      }),
    [current, codeColour, cardColour],
  );
  // The poster's paper card (owner, 13 Dec 2026): the reference's card and code. The card is white,
  // black or purple (white until one is picked), never the style's frame; the code takes the free
  // style's shape and the picked colours, black with purple corners until one is picked.
  const paper = useMemo(() => {
    const code = paperCode(isFree(current) ? current : 'purple', codeColour);
    return {
      code,
      card: paperCard(cardColour),
      svg: url ? paperCodeSvg(url, code) : '',
    };
  }, [current, codeColour, cardColour, url]);
  // A plan change (staff turning Pro on, a live update) draws it again, without a reload.
  // A chosen code colour is drawn into a Pro design by the API (not the photo mosaic: its code is
  // the photo's own light and dark). Nothing chosen keeps the design's own colours.
  const artColour =
    extras && design && design.kind !== 'photo'
      ? (codeColour ?? undefined)
      : undefined;
  const art = useArtImage(
    design ? design.id : null,
    artSize,
    `${profile.plan}${artTries || ''}`,
    target === PAGE_LINK ? undefined : target,
    artColour,
  );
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
      lettered,
    });
  }, [
    origin,
    url,
    label,
    profile.displayName,
    style,
    freeView,
    font,
    lettered,
  ]);

  useEffect(() => {
    let live = true;
    void apiFetch<QrArtCatalogue>('/v1/me/qr-art').then((result) => {
      if (!live) return;
      setDesignsFailed(!result.ok);
      if (result.ok) setDesigns(result.data.items);
    });
    return () => {
      live = false;
    };
    // Again when the plan changes: which designs are locked comes from this list.
  }, [pro, listTries]);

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
    const result = await fetchArt(
      design.id,
      1400,
      target === PAGE_LINK ? undefined : target,
      artColour,
    );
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
    download.download =
      target === PAGE_LINK
        ? `tipme-${profile.handle}-${design.id}.png`
        : `tipme-${profile.handle}-${target}-${design.id}.png`;
    download.click();
    trackOwnPage('qr_downloaded', {
      handle: profile.handle,
      surface: 'qr',
    });
    setTimeout(() => URL.revokeObjectURL(download.href), 1000);
  };

  /** The paper card as a picture, as the poster shows it (Share image, the Print card sheet). */
  const paperPicture = async (width: number) => {
    const canvas = document.createElement('canvas');
    await drawPaperCard(canvas, {
      code: { svg: paper.svg },
      card: paper.card,
      handle: profile.handle,
      label,
      lettered,
      width,
      fontFamily: font?.family,
    });
    return canvas;
  };

  const share = async () => {
    let canvas: HTMLCanvasElement;
    if (extras) canvas = await paperPicture(1080);
    else {
      canvas = document.createElement('canvas');
      drawQrCard(canvas, {
        url,
        label,
        name: profile.displayName,
        style,
        size: 1080,
        fontFamily: font?.family,
        lettered,
      });
    }
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    if (!blob) return;
    const name =
      target === PAGE_LINK
        ? `tipme-${profile.handle}.png`
        : `tipme-${profile.handle}-${target}.png`;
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
        trackOwnPage('recipient_shared_link', {
          handle: profile.handle,
          surface: 'qr',
        });
      } catch {
        // Closed the share sheet.
      }
      return;
    }
    const download = document.createElement('a');
    download.href = URL.createObjectURL(blob);
    download.download = name;
    download.click();
    trackOwnPage('qr_downloaded', {
      handle: profile.handle,
      surface: 'qr',
    });
    setTimeout(() => URL.revokeObjectURL(download.href), 1000);
  };

  // "SVG for print" (reference qrsvg): the free styles' code as a vector, in the saved colours.
  const downloadSvg = () => {
    if (design) return;
    // The poster's file is the code its card shows, with the quiet zone print needs.
    const blob = new Blob(
      [
        extras
          ? paperCodeSvg(url, paper.code, { print: true })
          : qrSvg(url, style),
      ],
      { type: 'image/svg+xml' },
    );
    const download = document.createElement('a');
    download.href = URL.createObjectURL(blob);
    download.download = qrFileName(profile.handle, target, 'svg');
    download.click();
    trackOwnPage('qr_downloaded', {
      handle: profile.handle,
      surface: 'qr',
    });
    setTimeout(() => URL.revokeObjectURL(download.href), 1000);
  };

  // The saved look: shown at once, saved to the profile, put back if it is refused.
  // Each save clears only what it set, and a reply older than the latest save is ignored, so two
  // quick taps never undo each other.
  const lookSaves = useRef(0);
  const saveLook = async (
    draft: typeof lookDraft,
    body: Pick<MyProfile, 'qrCodeColour' | 'qrCardColour' | 'qrShowHandle'>,
    said: string,
  ) => {
    const mine = ++lookSaves.current;
    setLookDraft((now) => ({ ...now, ...draft }));
    setSaved('');
    const result = await apiFetch<MyProfile>('/v1/me/profile', {
      method: 'PATCH',
      body,
    });
    const latest = mine === lookSaves.current;
    const clear = () =>
      setLookDraft((now) => {
        const next = { ...now };
        for (const key of Object.keys(draft) as (keyof typeof draft)[])
          delete next[key];
        return next;
      });
    if (result.ok) {
      if (latest) setProfile(result.data);
      clear();
      if (latest) setSaved(said);
    } else {
      clear();
      if (latest) setSaved('We couldn’t save that. Please try again.');
    }
  };
  /** null: back to the design's own colours. */
  const chooseCodeColour = (value: CodeColour | null) =>
    saveLook({ codeColour: value }, { qrCodeColour: value }, 'Colour saved');
  const chooseCardColour = (value: CardColour) =>
    saveLook(
      { cardColour: value },
      { qrCardColour: value },
      'Card colour saved',
    );
  const setLettering = (on: boolean) =>
    saveLook(
      { showHandle: on },
      { qrShowHandle: on },
      on
        ? 'Name and link shown on the card'
        : 'Name and link hidden on the card',
    );

  const fullScreen = async () => {
    if (!stage.current || (design && !art.ready)) return;
    if (!extras && !design && big.current)
      drawQrCard(big.current, {
        url,
        label,
        name: profile.displayName,
        style,
        size: 1200,
        fontFamily: font?.family,
        lettered,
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
    targets,
    target,
    finding,
    notFound,
    setTarget: setWhich,
    codeColour,
    cardColour,
    lettered,
    chooseCodeColour,
    chooseCardColour,
    setLettering,
    downloadSvg,
    paper,
    paperPicture,
    font: font?.family,
    reloadDesigns: () => setListTries((n) => n + 1),
    redraw: () => setArtTries((n) => n + 1),
    link,
    label,
    pro,
    listed,
    waiting,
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
