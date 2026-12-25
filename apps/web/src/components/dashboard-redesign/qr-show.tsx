'use client';
import { useEffect, useRef, useState } from 'react';
import type { useQr } from '@/app/dashboard/qr/use-qr';
import { trackOwnPage } from '@/lib/analytics';
import { qrFileName } from '@/lib/poster-qr';
import { paperCard } from '@/lib/qr-paper';
import { cardColourNow } from '@/lib/redesign-qr';
import { CodePicture, useCodeWait } from './qr-card';
import { sendQrPicture, svgAddress } from './qr-picture';
import { copyLink } from './toast';
import { useLook } from './use-look';

const SAID_MS = 3200;

/** What My QR and a campaign's own QR code share: the card's colour, saving, sharing and copying. */
export function useQrCard(model: ReturnType<typeof useQr>) {
  const { profile, design, art, previewing, saved, setSaved, target } = model;
  const [look] = useLook();
  const colour = cardColourNow(model.cardColour, look);
  const card = paperCard(colour);
  const wait = useCodeWait(model);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(''), SAID_MS);
    return () => window.clearTimeout(timer);
  }, [saved, setSaved]);

  const send = async (save: boolean) => {
    if (sending) return;
    const code = design ? art.url : svgAddress(model.paper.svg);
    if (!code || wait || previewing) return;
    setSending(true);
    const how = await sendQrPicture(
      { code, card, handle: profile.handle, lettered: model.lettered },
      {
        file: qrFileName(profile.handle, target, 'png'),
        title: `Tip ${profile.displayName} on TipMe`,
        url: model.link,
        save,
      },
    );
    setSending(false);
    if (how === 'failed')
      setSaved('We couldn’t make the picture. Please try again.');
    if (how === 'saved') setSaved('Picture saved');
    if (how === 'saved' || how === 'shared')
      trackOwnPage(
        how === 'saved' ? 'qr_downloaded' : 'recipient_shared_link',
        { handle: profile.handle, surface: 'qr' },
      );
  };
  const copy = async () => {
    if (await copyLink(model.link, setSaved))
      trackOwnPage('recipient_shared_link', {
        handle: profile.handle,
        surface: 'qr',
      });
  };
  return { look, colour, card, wait, send, copy };
}

/**
 * The code on the whole screen, for someone to scan: the browser's own full screen where it has one,
 * else the same view over the page. A tap anywhere, Escape or Close ends it.
 */
export function FullScreen({
  model,
  card,
}: {
  model: ReturnType<typeof useQr>;
  card: { card: string; text: string };
}) {
  const { stage, fullOpen, closeFullScreen, opener, profile } = model;
  const close = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (fullOpen) close.current?.focus();
    else if (wasOpen.current) opener.current?.focus();
    wasOpen.current = fullOpen;
  }, [fullOpen, opener]);
  return (
    <div
      ref={stage}
      className="dr-qrfull"
      role="dialog"
      aria-modal="true"
      aria-label="Your QR code, full screen"
      hidden={!fullOpen}
      style={{ background: card.card, color: card.text }}
      onClick={closeFullScreen}
      onKeyDown={(event) => {
        if (event.key === 'Escape') closeFullScreen();
        if (event.key === 'Tab') {
          event.preventDefault();
          close.current?.focus();
        }
      }}
    >
      <p className="dr-qrfull__scan">Scan to tip</p>
      <CodePicture model={model} />
      <p className="dr-qrfull__name">@{profile.handle}</p>
      <button
        ref={close}
        type="button"
        className="dr-btn"
        onClick={(event) => {
          event.stopPropagation();
          closeFullScreen();
        }}
      >
        Close
      </button>
    </div>
  );
}
