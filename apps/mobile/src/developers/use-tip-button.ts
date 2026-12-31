import { useCallback, useState } from 'react';
import type { PublicProfile } from '@tipme/contracts';
import {
  embedDefaultLabel,
  type EmbedColour,
  type EmbedStyle,
} from '@tipme/contracts/tip-link';
import { useRecipient } from '@/components/account/recipient-context';
import { nairaLabel } from '@/components/embed/embed-pieces';
import { usePaymentMode } from '@/components/payment-mode-context';
import { checkoutApiUrl } from '@/lib/api-client';
import { API_ORIGIN, avatarSource } from '@/lib/avatar-source';
import {
  builderErrors,
  builderTag,
  iframeSnippet,
  scriptSnippet,
  tipLink,
  typedNaira,
} from '@/lib/developers/embed-snippet';
import { profileTippingClosed } from '@/lib/payment-mode';
import type { SessionResult } from '@/lib/session-client';
import { amountOptions } from '@/lib/tip-amounts';
import { useRelease } from '~/shell/release';
import { useRead } from './parts';

/** The ways to put it on a website: two kinds of code, a link, and a QR code. */
export type How = 'script' | 'iframe' | 'link' | 'qr';
export const STYLES: { id: EmbedStyle; label: string }[] = [
  { id: 'button', label: 'Button' },
  { id: 'badge', label: 'Badge' },
  { id: 'card', label: 'Card' },
];
export const COLOURS: { id: EmbedColour; label: string }[] = [
  { id: 'purple', label: 'Purple' },
  { id: 'black', label: 'Black' },
  { id: 'white', label: 'White' },
];

/** The page as a supporter reads it: whether it takes tips now. */
async function readPage(handle: string): Promise<SessionResult<PublicProfile>> {
  try {
    const response = await fetch(
      checkoutApiUrl(`/v1/profiles/${encodeURIComponent(handle)}`),
      { cache: 'no-store' },
    );
    if (!response.ok)
      return { ok: false, status: response.status, code: 'FAILED' };
    const { data } = (await response.json()) as { data: PublicProfile };
    return { ok: true, status: response.status, data };
  } catch {
    return { ok: false, status: 0, code: 'NETWORK' };
  }
}

/** Whether the page takes tips now: a button on a website says so when it doesn't. */
export function useOpenPage(handle: string) {
  const payments = usePaymentMode();
  const { value, reload } = useRead(
    useCallback(() => readPage(handle), [handle]),
  );
  const closed =
    value.kind === 'ok' &&
    (profileTippingClosed(payments, value.data) ||
      value.data.acceptingTips === false);
  return { kind: value.kind, closed, reload };
}

/** What is chosen for the tip button, and the code or link that makes. The same on both phones. */
export function useTipButton(start: How) {
  const { profile } = useRecipient();
  const release = useRelease();
  const options = amountOptions(profile.tipAmounts);
  const presets = options.presets.map((preset) => preset.minor);
  const usual = embedDefaultLabel(profile.displayName);
  const [style, setStyle] = useState<EmbedStyle>('button');
  const [colour, setColour] = useState<EmbedColour>('purple');
  const [label, setLabel] = useState(usual);
  const [amounts, setAmounts] = useState<number[]>(presets);
  const [startAt, setStartAt] = useState('');
  const [place, setPlace] = useState('');
  const [how, setHow] = useState<How>(start);
  const origin = window.location.origin;

  const errors = builderErrors(
    { style, label, amountText: startAt, tag: place, amountsMinor: amounts },
    { minMinor: options.minMinor },
  );
  const chosen = presets.filter((minor) => amounts.includes(minor));
  const choices = {
    origin,
    handle: profile.handle,
    displayName: profile.displayName,
    style,
    colour,
    label,
    amountsMinor: chosen,
  };
  const amountNaira = errors.amount ? null : typedNaira(startAt);
  const tag = errors.tag ? null : builderTag(place);
  const linkWith = (tagged: string | null) =>
    tipLink({ origin, handle: profile.handle, amountNaira, tag: tagged });
  // A code counts as a QR scan, as My QR's does, unless the place has a name of its own.
  const qrLink = linkWith(tag ?? 'qr');
  const linked = how === 'link' || how === 'qr';
  // Copying waits only for the fields this one carries.
  const blocked = Boolean(
    linked ? errors.amount || errors.tag : errors.label || errors.amounts,
  );
  const text =
    how === 'script'
      ? scriptSnippet(choices)
      : how === 'iframe'
        ? iframeSnippet(choices)
        : linkWith(tag);
  const shown = chosen.length ? chosen : presets;
  return {
    how,
    setHow,
    style,
    setStyle,
    colour,
    setColour,
    label,
    setLabel,
    presets,
    amounts,
    setAmount: (minor: number, on: boolean) =>
      setAmounts(
        presets.filter((one) => (one === minor ? on : amounts.includes(one))),
      ),
    startAt,
    setStartAt,
    place,
    setPlace,
    errors,
    /** A mistake in what this one carries: it isn't copied until that is put right. */
    blocked,
    linked,
    text,
    qrLink,
    tag,
    amountNaira,
    /** The words on the button. */
    words: label.trim() || usual,
    /** What the preview is, for someone who can't see it. */
    said: `Preview: ${
      style === 'card'
        ? `a card with ${shown.map(nairaLabel).join(', ')}`
        : style === 'badge'
          ? 'a badge, Tip on tipme'
          : `a button, ${label.trim() || usual}`
    }`,
    card: {
      name: profile.displayName,
      handle: profile.handle,
      photo: profile.avatarPath
        ? (avatarSource(profile.avatarPath, profile.displayName, API_ORIGIN)
            ?.src ?? null)
        : null,
      amountsMinor: shown,
      startMinor:
        options.defaultMinor !== null && chosen.includes(options.defaultMinor)
          ? options.defaultMinor
          : (shown[0] ?? options.minMinor),
      fresh: release?.publicRedesign === true,
    },
  };
}
