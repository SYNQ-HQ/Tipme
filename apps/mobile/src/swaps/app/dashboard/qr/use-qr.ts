import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FREE_QR_STYLES,
  type CampaignList,
  type MyProfile,
  type QrArtCatalogue,
  type QrArtItem,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { PAGE_LINK, qrTarget, qrTargets } from '@/lib/poster-qr';
import { useArtImage } from '@/lib/qr-art-client';
import { applyLook, type CardColour, type CodeColour } from '@/lib/qr-look';
import { paperCard, paperCode, paperCodeSvg } from '@/lib/qr-paper';
import { styleById } from '@/lib/qr-render';
import { saidWords } from '@/lib/redesign-qr';
import { apiFetch } from '@/lib/session-client';
import { WEB_ORIGIN } from '~/native/config';
import { say } from '~/ui/toast';

// My QR's state, reads and saves: the website's use-qr.ts, rule for rule, without its canvases, downloads
// and browser full screen (it touches `document`, which a phone doesn't have). The code, its colours and
// its address come from the same shared files; test/qr-hook.test.ts holds the two to the same requests
// and the same words.

export const isFree = (id: string) =>
  (FREE_QR_STYLES as readonly string[]).includes(id);

/** Choices tried on together: the code shows them, and nothing is saved until they are kept. */
interface Trial {
  style: string;
  codeColour: CodeColour | null;
  cardColour: CardColour | null;
  lettered: boolean;
  /** The server said this one needs Pro. */
  refused: boolean;
}

type Look = {
  codeColour?: CodeColour | null;
  cardColour?: CardColour | null;
  showHandle?: boolean;
};

export function useQr({
  start = PAGE_LINK,
  only,
  artSize = 1024,
}: {
  /** The link chosen first: a campaign's ending, when a campaign opened the screen. */
  start?: string;
  /** The one campaign this code is for, already loaded by the caller: no list, no choice. */
  only?: string;
  /** How sharp a Pro design is drawn, in pixels across. */
  artSize?: number;
} = {}) {
  const { profile, setProfile } = useRecipient();
  const [which, setWhich] = useState(start);
  const [campaigns, setCampaigns] = useState<CampaignList['campaigns'] | null>(
    null,
  );
  const [campaignsFailed, setCampaignsFailed] = useState(false);
  useEffect(() => {
    if (only) return;
    let live = true;
    void apiFetch<CampaignList>('/v1/me/campaigns').then((result) => {
      if (!live) return;
      if (result.ok) setCampaigns(result.data.campaigns);
      else setCampaignsFailed(true);
    });
    return () => {
      live = false;
    };
  }, [only]);
  const targets = qrTargets(campaigns);
  // A campaign that never loaded (or is gone) is the page link: never a dead link on a card.
  const target =
    only ?? (targets.some((t) => t.id === which) ? which : PAGE_LINK);
  const asked = start !== PAGE_LINK && which === start && target === PAGE_LINK;
  const finding = asked && campaigns === null && !campaignsFailed;
  const notFound = asked && !finding;
  const { link, url, label } = qrTarget(WEB_ORIGIN, profile.handle, target);

  // The choice shows at once; the saved profile catches up (and wins back if saving fails).
  const [chosen, setChosen] = useState<string | null>(null);
  const pro = profile.plan === 'pro';
  const [listTries, setListTries] = useState(0);
  const [artTries, setArtTries] = useState(0);
  const [designs, setDesigns] = useState<QrArtItem[] | null>(null);
  const [designsFailed, setDesignsFailed] = useState(false);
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

  // A design a Free page is only looking at: it is never saved, and never printed.
  const [looking, setLooking] = useState<string | null>(null);
  const [trial, setTrial] = useState<Trial | null>(null);
  const current = trial?.style ?? chosen ?? profile.qrStyle;
  const viewing = trial?.style ?? looking ?? current;
  // The list may not have loaded yet (or may have failed): the saved design still shows.
  const design: QrArtItem | null = isFree(viewing)
    ? null
    : (designs?.find((item) => item.id === viewing) ?? {
        id: viewing as QrArtItem['id'],
        name: viewing.charAt(0).toUpperCase() + viewing.slice(1),
        kind: 'style',
        locked: !pro,
        thumb: '',
        note: null,
      });

  const [draft, setDraft] = useState<Look>({});
  const codeColour = trial
    ? trial.codeColour
    : draft.codeColour !== undefined
      ? draft.codeColour
      : (profile.qrCodeColour ?? null);
  const cardColour = trial
    ? trial.cardColour
    : draft.cardColour !== undefined
      ? draft.cardColour
      : (profile.qrCardColour ?? null);
  const lettered =
    trial?.lettered ?? draft.showHandle ?? profile.qrShowHandle ?? true;
  const freeStyle = isFree(current) ? current : 'purple';
  const style = useMemo(
    () => applyLook(styleById(freeStyle), { codeColour, cardColour }),
    [freeStyle, codeColour, cardColour],
  );
  const paper = useMemo(() => {
    const code = paperCode(freeStyle, codeColour);
    return { code, card: paperCard(cardColour), svg: paperCodeSvg(url, code) };
  }, [freeStyle, codeColour, cardColour, url]);
  // A chosen code colour is drawn into a Pro design by the API, but not into the photo mosaic: its code is
  // the photo's own light and dark.
  const art = useArtImage(
    design ? design.id : null,
    artSize,
    `${profile.plan}${artTries || ''}`,
    target === PAGE_LINK ? undefined : target,
    // Nor into a design that is only being looked at.
    design && design.kind !== 'photo' && !looking && !(trial && design.locked)
      ? (codeColour ?? undefined)
      : undefined,
  );
  // What the API actually drew wins over what this page last believed about its plan.
  const previewing =
    design !== null && (art.ready ? art.preview : design.locked);

  // Each save clears only what it set, and a reply older than the latest save is ignored, so two quick
  // taps never undo each other.
  const saves = useRef(0);
  const picks = useRef(0);
  const colours = useRef(0);
  const forget = (next: Look) =>
    setDraft((now) => {
      const left = { ...now };
      for (const key of Object.keys(next) as (keyof Look)[]) delete left[key];
      return left;
    });

  // A design is shown as its own small picture shows it. A colour chosen for the one before would be drawn
  // over every design tapped after it, and they would all look alike (owner, 29 Dec 2026).
  const choose = async (styleId: string) => {
    const mine = ++saves.current;
    const picked = ++picks.current;
    const coloured = ++colours.current;
    const own: Look = { codeColour: null };
    setChosen(styleId);
    setDraft((now) => ({ ...now, ...own }));
    const result = await apiFetch<MyProfile>('/v1/me/profile', {
      method: 'PATCH',
      body: { qrStyle: styleId, qrCodeColour: null },
    });
    const latest = mine === saves.current;
    if (result.ok && latest) setProfile(result.data);
    // A colour tapped since then stays; so does this one until a reply that knows it is taken.
    if (coloured === colours.current && (latest || !result.ok)) forget(own);
    // Another design was tapped since then: its own answer speaks.
    if (picked !== picks.current) return;
    if (result.ok) {
      say('Style saved');
      return;
    }
    setChosen(null);
    if (result.code === 'QR_DESIGN_PRO_REQUIRED') {
      // The plan changed under an open page: show what is true, as a preview.
      setLooking(styleId);
      say(
        'Saving a Pro design is part of TipMe Pro, and this page is on the Free plan. You can still preview it.',
      );
    } else say('We couldn’t save the style. Please try again.');
  };
  const pick = (styleId: string) => {
    if (isFree(styleId) || pro) {
      setLooking(null);
      void choose(styleId);
      return;
    }
    const name =
      designs?.find((item) => item.id === styleId)?.name ?? 'This design';
    say(`${name} is a Pro design. This is a preview, and printing needs Pro.`);
    setLooking(styleId);
  };

  const saveLook = async (
    next: Look,
    body: Pick<MyProfile, 'qrCodeColour' | 'qrCardColour' | 'qrShowHandle'>,
    said: string,
  ) => {
    const mine = ++saves.current;
    if (next.codeColour !== undefined) colours.current += 1;
    setDraft((now) => ({ ...now, ...next }));
    const result = await apiFetch<MyProfile>('/v1/me/profile', {
      method: 'PATCH',
      body,
    });
    const latest = mine === saves.current;
    if (result.ok && latest) setProfile(result.data);
    forget(next);
    if (latest)
      say(
        result.ok
          ? saidWords(said)
          : 'We couldn’t save that. Please try again.',
      );
  };

  const saved: Omit<Trial, 'refused'> = {
    style: profile.qrStyle,
    codeColour: profile.qrCodeColour ?? null,
    cardColour: profile.qrCardColour ?? null,
    lettered: profile.qrShowHandle ?? true,
  };
  const [keeping, setKeeping] = useState(false);
  /** Tries something on. Another design comes in its own colours; the saved one, in the saved ones. */
  const tryOn = (next: Partial<Omit<Trial, 'refused'>>) =>
    setTrial((now) => {
      const was = now ?? { ...saved, refused: false };
      if (next.style === undefined || next.style === was.style)
        return { ...was, ...next };
      return {
        ...was,
        codeColour: next.style === saved.style ? saved.codeColour : null,
        ...next,
        refused: false,
      };
    });
  /** Saves all that was tried on, in one go. Whether it is done with. */
  const keep = async (): Promise<boolean> => {
    if (!trial) return true;
    const body = {
      ...(trial.style === saved.style ? {} : { qrStyle: trial.style }),
      ...(trial.codeColour === saved.codeColour
        ? {}
        : { qrCodeColour: trial.codeColour }),
      ...(trial.cardColour === saved.cardColour
        ? {}
        : { qrCardColour: trial.cardColour }),
      ...(trial.lettered === saved.lettered
        ? {}
        : { qrShowHandle: trial.lettered }),
    };
    if (Object.keys(body).length > 0) {
      setKeeping(true);
      const result = await apiFetch<MyProfile>('/v1/me/profile', {
        method: 'PATCH',
        body,
      });
      setKeeping(false);
      if (!result.ok) {
        const pro = result.code === 'QR_DESIGN_PRO_REQUIRED';
        if (pro) setTrial({ ...trial, refused: true });
        say(
          pro
            ? 'Saving a Pro design is part of TipMe Pro, and this page is on the Free plan. You can still preview it.'
            : 'We couldn’t save that. Please try again.',
        );
        return false;
      }
      setProfile(result.data);
    }
    setTrial(null);
    return true;
  };

  return {
    /** The iPhone's way of choosing: several things tried on, then kept or dropped together. */
    trying: {
      on: tryOn,
      keep,
      keeping,
      drop: () => setTrial(null),
      needsPro: trial !== null && (trial.refused || (design?.locked ?? false)),
    },
    profile,
    targets,
    target,
    setTarget: setWhich,
    finding,
    notFound,
    link,
    label,
    pro,
    designs,
    designsFailed,
    reloadDesigns: () => setListTries((n) => n + 1),
    current,
    viewing,
    design,
    style,
    paper,
    /** What a free style's file for a print shop holds: the code with its size and quiet zone. */
    printSvg: () => paperCodeSvg(url, paper.code, { print: true }),
    art,
    redraw: () => setArtTries((n) => n + 1),
    previewing,
    setLooking,
    pick,
    codeColour,
    cardColour,
    lettered,
    /** null: back to the design's own colours. */
    chooseCodeColour: (value: CodeColour | null) =>
      saveLook({ codeColour: value }, { qrCodeColour: value }, 'Colour saved'),
    chooseCardColour: (value: CardColour) =>
      saveLook(
        { cardColour: value },
        { qrCardColour: value },
        'Card colour saved',
      ),
    setLettering: (on: boolean) =>
      saveLook(
        { showHandle: on },
        { qrShowHandle: on },
        on
          ? 'Name and link shown on the card'
          : 'Name and link hidden on the card',
      ),
  };
}
export type QrModel = ReturnType<typeof useQr>;
