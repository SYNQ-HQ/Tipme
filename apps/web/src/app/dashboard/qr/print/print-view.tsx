'use client';
import Link from 'next/link';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  CAMPAIGN_SLUG_PATTERN,
  FREE_QR_STYLES,
  type CampaignList,
} from '@tipme/contracts';
import { Button } from '@tipme/ui';
import { useRecipient } from '@/components/account/recipient-context';
import { interfaceFont, interfaceFontWhenReady } from '@/lib/brand-font';
import { drawQrCard } from '@/lib/qr-card';
import { trackOwnPage } from '@/lib/analytics';
import { styleById } from '@/lib/qr-render';
import { applyLook } from '@/lib/qr-look';
import { useArtImage } from '@/lib/qr-art-client';
import { PAGE_LINK, qrTarget, qrTargets } from '@/lib/poster-qr';
import { apiFetch } from '@/lib/session-client';
import {
  QR_FORMATS,
  QR_TENT_FORMAT,
  QrFormat,
  type QrFormatId,
} from '../formats/formats';

const noSubscription = () => () => undefined;

/** A printable A6 table card, or a Pro design in one of the formats (print stylesheet hides everything else). */
export default function PrintCardPage({
  poster = false,
}: {
  poster?: boolean;
}) {
  const { profile } = useRecipient();
  const id = useId();
  const origin = useSyncExternalStore(
    noSubscription,
    () => location.origin,
    () => '',
  );
  // The poster's "Print card" sheet opens this page with ?size=tent|sticker and ?c=<campaign ending>;
  // without them (today's address) this page is exactly as it was: A6, the page's own link.
  const query = useSyncExternalStore(
    noSubscription,
    () => location.search,
    () => '',
  );
  const params = new URLSearchParams(poster ? query : '');
  const sizeParam = params.get('size');
  const size =
    sizeParam === 'tent' || sizeParam === 'sticker' ? sizeParam : null;
  const campaignParam = params.get('c');
  const asked =
    campaignParam && CAMPAIGN_SLUG_PATTERN.test(campaignParam)
      ? campaignParam
      : null;
  // The same rule as the picker: one of the page's campaigns (running or stopped, whose link still
  // opens the page) has its own link; any other ending (a stale bookmark) prints the page's link.
  // Wait for the list before drawing.
  const [known, setKnown] = useState<string[] | null>(null);
  useEffect(() => {
    if (!asked) return;
    let live = true;
    void apiFetch<CampaignList>('/v1/me/campaigns').then((result) => {
      if (!live) return;
      setKnown(
        result.ok
          ? qrTargets(result.data.campaigns).map((target) => target.id)
          : [],
      );
    });
    return () => {
      live = false;
    };
  }, [asked]);
  const waiting = asked !== null && known === null;
  const campaign = asked && known?.includes(asked) ? asked : null;
  // The code carries a QR tag so scans can be counted (PR-009); the printed text stays plain.
  const { url, label } = qrTarget(
    origin,
    profile.handle,
    campaign ?? PAGE_LINK,
  );
  const canvas = useRef<HTMLCanvasElement>(null);
  // The server only sends a real code to a Pro page, and the saved style is `purple` once a page
  // leaves Pro, so a Pro design here always belongs to a Pro page.
  const proDesign =
    profile.plan === 'pro' &&
    !(FREE_QR_STYLES as readonly string[]).includes(profile.qrStyle);
  const [picked, setFormat] = useState<QrFormatId | null>(null);
  const format: QrFormatId =
    picked ??
    (size === 'sticker' ? 'sticker' : size === 'tent' ? 'tent' : 'counter');
  const formats = size ? [...QR_FORMATS, QR_TENT_FORMAT] : QR_FORMATS;
  // From the poster, a Pro design prints in the saved code colour, as My QR shows it (not the photo
  // mosaic, which keeps the photo's own colours).
  const art = useArtImage(
    proDesign && !waiting ? profile.qrStyle : null,
    1400,
    undefined,
    campaign ?? undefined,
    poster && profile.qrStyle !== 'mosaic'
      ? (profile.qrCodeColour ?? undefined)
      : undefined,
  );
  // The Free card is lettered in the page's own font once it has loaded (Arial if it never does).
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
  useEffect(() => {
    if (!proDesign && !waiting && origin && canvas.current && font)
      drawQrCard(canvas.current, {
        url,
        label,
        name: profile.displayName,
        // A look saved from the poster My QR shows while the poster switch is on (the card prints as
        // it is seen); with it off the style's own colours, as today.
        style: poster
          ? applyLook(styleById(profile.qrStyle), {
              codeColour: profile.qrCodeColour ?? null,
              cardColour: profile.qrCardColour ?? null,
            })
          : styleById(profile.qrStyle),
        size: 1240,
        fontFamily: font.family,
        lettered: poster ? (profile.qrShowHandle ?? true) : true,
      });
  }, [
    poster,
    waiting,
    profile.qrCodeColour,
    profile.qrCardColour,
    profile.qrShowHandle,
    proDesign,
    origin,
    url,
    label,
    profile.displayName,
    profile.qrStyle,
    font,
  ]);
  const print = () => {
    trackOwnPage('qr_printed', { handle: profile.handle, surface: 'qr' });
    window.print();
  };
  const cardCanvas = (
    <canvas
      ref={canvas}
      className="print-card__canvas"
      role="img"
      aria-label={`QR code for ${label}`}
    />
  );
  return (
    <div className="print-card">
      <h1 className="print-hide">Print your card</h1>
      {proDesign && art.ready && art.preview ? (
        // The page was moved to Free after this screen loaded: the server drew a marked preview.
        <div className="print-hide qr-locked" role="alert">
          <p>
            This page is on the Free plan now, so this design is only a preview
            that leads to the TipMe home page. It can’t be printed.
          </p>
          <Link
            className="tm-button tm-button--primary"
            href="/dashboard/settings#pro"
          >
            See what Pro includes
          </Link>
        </div>
      ) : proDesign ? (
        <>
          <p className="print-hide tm-hint">
            Choose a format, then print. The code is the same in each one, and
            it leads to your page.
          </p>
          <fieldset className="print-hide qr-formats">
            <legend>Format</legend>
            {formats.map((option) => (
              <label key={option.id} className="qr-style qr-pick">
                <input
                  type="radio"
                  name={`${id}-format`}
                  value={option.id}
                  checked={format === option.id}
                  onChange={() => setFormat(option.id)}
                />
                {/* A small paper picture of the format; the words below name it. */}
                <span
                  className="qr-pick__art"
                  data-format={option.id}
                  aria-hidden="true"
                />
                <span>
                  {option.name}
                  <small className="qr-style__premium">{option.size}</small>
                </span>
              </label>
            ))}
          </fieldset>
          {art.error ? (
            <div role="alert">
              <p>{art.error.message}</p>
              {(art.error.code === 'QR_ART_PHOTO_REQUIRED' ||
                art.error.code === 'QR_ART_PHOTO_TOO_LARGE') && (
                <Link href="/dashboard/settings#photo">
                  Change your page photo
                </Link>
              )}
            </div>
          ) : art.ready && art.url ? (
            <QrFormat
              format={format}
              src={art.url}
              name={profile.displayName}
              role={profile.role}
              label={label}
            />
          ) : (
            <p className="print-hide">Drawing your design…</p>
          )}
        </>
      ) : (
        <>
          <p className="print-hide tm-hint">
            {size === 'sticker'
              ? 'Prints 80 mm across. Cut along the edge.'
              : size === 'tent'
                ? 'Prints on A6 (postcard size). Cut along the dashed line and stand it on the counter.'
                : 'Prints on A6 (postcard size). Cut along the edge and stand it on the counter.'}
          </p>
          {/* The card draws the link itself, so it is printed once. */}
          {size ? (
            <div className={`print-size print-size--${size}`}>{cardCanvas}</div>
          ) : (
            cardCanvas
          )}
        </>
      )}
      <div className="print-hide qr-actions">
        <Button
          onClick={print}
          disabled={waiting || (proDesign && !(art.ready && !art.preview))}
        >
          Print
        </Button>
        <Link className="tm-button tm-button--secondary" href="/dashboard/qr">
          Back
        </Link>
      </div>
    </div>
  );
}
