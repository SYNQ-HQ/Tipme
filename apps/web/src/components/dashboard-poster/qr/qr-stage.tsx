'use client';
import Link from 'next/link';
import type { QrArtItem } from '@tipme/contracts';
import { PosterSticker } from '../poster-sticker';
import type { useArtImage } from '@/lib/qr-art-client';

type ArtImage = ReturnType<typeof useArtImage>;

/**
 * The code on its card (reference .qrstage / .qrcardx): a paper card tilted on the lilac scene with
 * a heart sticker, as the reference. The card is the reference's (white, black or purple paper,
 * "Scan to tip", the white code box, the handle and the link); in the box is the code: the free
 * style's vector, or the API's picture for a design (or a marked preview for a locked one).
 */
export function QrStage({
  design,
  art,
  previewing,
  label,
  style,
  paper,
  lettered,
  handle,
}: {
  design: QrArtItem | null;
  art: ArtImage;
  previewing: boolean;
  label: string;
  style: { name: string };
  paper: { svg: string; card: { className: string } };
  lettered: boolean;
  handle: string;
}) {
  return (
    <div className="dpq-stage">
      <PosterSticker
        kind="heart"
        style={
          { top: '6px', right: '12%', '--sr': '14deg' } as React.CSSProperties
        }
      />
      <div
        className={`dp-paper dpq-card${paper.card.className ? ` ${paper.card.className}` : ''}`}
        data-testid="qr-card"
      >
        {lettered && <span className="dpq-scan">Scan to tip</span>}
        {!design ? (
          <div
            className="dpq-qrbox"
            role="img"
            aria-label={`QR code for ${label}, ${style.name} style`}
            // The code is built here from the link alone (lib/qr-paper), never from text a person typed.
            dangerouslySetInnerHTML={{ __html: paper.svg }}
          />
        ) : (
          <div
            className="dpq-qrbox dpq-plate"
            aria-busy={!art.ready && !art.error}
          >
            {art.error ? (
              <div role="alert" className="dpq-plate-note">
                <p>{art.error.message}</p>
                {(art.error.code === 'QR_ART_PHOTO_REQUIRED' ||
                  art.error.code === 'QR_ART_PHOTO_TOO_LARGE') && (
                  <Link href="/dashboard/settings#photo">
                    Change your page photo
                  </Link>
                )}
              </div>
            ) : (
              <>
                {art.previous && (
                  // eslint-disable-next-line @next/next/no-img-element -- a private image from the API
                  <img
                    className="dpq-image dpq-image-under"
                    src={art.previous}
                    alt=""
                  />
                )}
                {art.url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a private image from the API
                  <img
                    key={art.version}
                    className={`dpq-image${art.previous ? ' dpq-image-fade' : ''}`}
                    src={art.url}
                    onAnimationEnd={art.clearPrevious}
                    alt={
                      art.ready
                        ? previewing
                          ? `Preview of the ${design.name} QR design. It leads to the TipMe home page, not your page.`
                          : `QR code for ${label}, ${design.name} design`
                        : 'The last design, while the next one is drawn'
                    }
                  />
                ) : (
                  <p className="dpq-plate-note">Drawing your design…</p>
                )}
              </>
            )}
          </div>
        )}
        {lettered && (
          <>
            <span className="dpq-h">@{handle}</span>
            <span className="dpq-u">{label}</span>
          </>
        )}
      </div>
    </div>
  );
}
