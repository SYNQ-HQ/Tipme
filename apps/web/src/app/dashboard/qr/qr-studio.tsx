'use client';
import Link from 'next/link';
import { Button, Surface } from '@tipme/ui';
import { usePaymentMode } from '@/components/payment-mode-context';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { groupDesigns } from '@/lib/qr-groups';
import { frameCss, QR_STYLES } from '@/lib/qr-render';
import { artSrc } from '@/lib/qr-art-client';
import { useQr } from './use-qr';

/** Choose a style, then print, show full screen or share the code. */
export function QrStudio() {
  const {
    id,
    label,
    designs,
    designsFailed,
    brokenThumbs,
    setBrokenThumbs,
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
  } = useQr();
  const copy = paymentModeCopy(usePaymentMode());
  // Computed here, so TypeScript narrows `design` in the branches below.
  const freeView = design === null;

  return (
    <div className="qr-studio">
      <h1>My QR code</h1>
      <p className="tm-hint">{copy.qrHint}</p>
      <div className="qr-studio__layout">
        <Surface material="paper" className="qr-studio__panel">
          {freeView ? (
            <canvas
              ref={preview}
              className="qr-preview"
              role="img"
              aria-label={`QR code for ${label}, ${style.name} style`}
            />
          ) : (
            <div className="qr-design">
              <div
                className="qr-design__plate"
                aria-busy={!art.ready && !art.error}
              >
                {art.error ? (
                  <div role="alert" className="qr-design__error">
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
                    {/* While the next picture loads, the last one stays; it fades out under the new one. */}
                    {art.previous && (
                      // eslint-disable-next-line @next/next/no-img-element -- a private image from the API
                      <img
                        className="qr-design__image qr-design__image--under"
                        src={art.previous}
                        alt=""
                      />
                    )}
                    {art.url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a private image from the API
                      <img
                        key={art.version}
                        className={`qr-design__image${art.previous ? ' qr-design__image--fade' : ''}`}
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
                      <p className="qr-design__wait">Drawing your design…</p>
                    )}
                  </>
                )}
              </div>
              {design.note && !previewing && (
                <p className="tm-hint">{design.note}</p>
              )}
            </div>
          )}
        </Surface>
        <div>
          {previewing && design && (
            <div className="qr-locked">
              <h2>{design.name}</h2>
              <p>
                This is a preview of a Pro design. It doesn’t lead to your page
                yet. Upgrade to Pro to print, download or show it.
              </p>
              <Link
                className="tm-button tm-button--primary"
                href="/dashboard/settings#pro"
              >
                Upgrade to use this design
              </Link>
              <Button
                variant="secondary"
                onClick={() => {
                  setLooking(null);
                  setSaved('');
                  // Leaving the locked panel puts focus on the style in use, so it is never lost.
                  requestAnimationFrame(() =>
                    document.getElementById(`${id}-${current}`)?.focus(),
                  );
                }}
              >
                Use a free style instead
              </Button>
            </div>
          )}
          {/* The studio's one live region, always mounted, right under the Upgrade panel at every
              width: on a phone "… is a Pro design" is seen beside the Upgrade link. */}
          <p role="status" className="settings-saved">
            {saved}
          </p>
          <fieldset className="qr-styles">
            <legend>Style</legend>
            {QR_STYLES.map((option) => (
              <label
                key={option.id}
                className="qr-style"
                htmlFor={`${id}-${option.id}`}
              >
                <input
                  id={`${id}-${option.id}`}
                  type="radio"
                  name={`${id}-style`}
                  value={option.id}
                  checked={viewing === option.id}
                  onChange={() => pick(option.id)}
                />
                <span
                  className="qr-style__swatch"
                  style={{ background: frameCss(option.frame) }}
                  aria-hidden="true"
                />
                <span>{option.name}</span>
              </label>
            ))}
          </fieldset>
          {/* Three lists, one radio group: arrow keys move through every design. */}
          {designs &&
            groupDesigns(designs).map((group) => (
              <fieldset key={group.id} className="qr-styles qr-designs">
                <legend>{group.legend}</legend>
                {group.items.map((option) => (
                  <label
                    key={option.id}
                    className="qr-style qr-style--design"
                    htmlFor={`${id}-${option.id}`}
                  >
                    <input
                      id={`${id}-${option.id}`}
                      type="radio"
                      name={`${id}-style`}
                      value={option.id}
                      checked={viewing === option.id}
                      onChange={() => pick(option.id)}
                    />
                    {brokenThumbs.has(option.id) ? (
                      <span className="qr-style__thumb" aria-hidden="true" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element -- a private image from the API
                      <img
                        className="qr-style__thumb"
                        src={artSrc(option.thumb)}
                        alt=""
                        loading="lazy"
                        width={40}
                        height={40}
                        onError={() =>
                          setBrokenThumbs((now) => new Set(now).add(option.id))
                        }
                      />
                    )}
                    <span>
                      {option.name}
                      {option.locked && (
                        <small className="qr-style__premium">Pro design</small>
                      )}
                    </span>
                  </label>
                ))}
              </fieldset>
            ))}
          {designsFailed && (
            <p role="alert" className="tm-hint">
              The Pro designs couldn’t be loaded, so only your free styles are
              listed. Please reload to try again.
            </p>
          )}
          <p className="qr-link">{label}</p>
          {!previewing && (
            <div className="qr-actions">
              <Link
                className="tm-button tm-button--secondary"
                href="/dashboard/qr/print"
              >
                Print card
              </Link>
              {/* A design is shown from the picture the API drew: until it has, full screen is blank. */}
              <Button
                variant="secondary"
                disabled={design !== null && !art.ready}
                onClick={() => void fullScreen()}
              >
                Show full screen
              </Button>
              <Button
                onClick={() => void (design ? downloadDesign() : share())}
              >
                {design ? 'Download image' : 'Share image'}
              </Button>
            </div>
          )}
        </div>
      </div>
      <div ref={stage} className="qr-stage">
        {design && !previewing && art.ready ? (
          // eslint-disable-next-line @next/next/no-img-element -- a private image from the API
          <img
            className="qr-stage__image"
            src={art.url ?? undefined}
            alt={`QR code for ${label}`}
          />
        ) : (
          <canvas ref={big} role="img" aria-label={`QR code for ${label}`} />
        )}
        <Button
          variant="secondary"
          onClick={() => void document.exitFullscreen().catch(() => undefined)}
        >
          Close
        </Button>
      </div>
    </div>
  );
}
