'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { frameCss, QR_STYLES } from '@/lib/qr-render';
import { artSrc } from '@/lib/qr-art-client';
import { groupDesigns } from '@/lib/qr-groups';
import { showsProNote, styleLabel } from '@/lib/poster-qr';
import { shake } from '../effects';
import { NavIcon, type NavIconName } from '../nav-icons';
import type { useQr } from '@/app/dashboard/qr/use-qr';

type Model = ReturnType<typeof useQr>;

function Action({
  tone,
  icon,
  onClick,
  disabled,
  children,
}: {
  tone: 'k' | 'p' | 'plain' | 'ghost';
  icon: NavIconName;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`dpq-pill dpq-pill-${tone}`}
      onClick={onClick}
      disabled={disabled}
    >
      <NavIcon name={icon} />
      {children}
    </button>
  );
}

/**
 * The controls card (reference SCREENS.qr, right column): the style grid, then Show full screen,
 * the download or share, Print card and Copy link. The styles are today's (the three free ones and
 * the Pro designs), so the code a person picks is the one the page already saves. Which link,
 * colours, card colour and the handle switch are not offered: see the report.
 */
export function QrControls({
  model,
  copyLink,
  onPrint,
}: {
  model: Model;
  copyLink: () => void;
  onPrint: () => void;
}) {
  const {
    id,
    profile,
    label,
    designs,
    designsFailed,
    brokenThumbs,
    setBrokenThumbs,
    setLooking,
    current,
    viewing,
    design,
    art,
    previewing,
    saved,
    setSaved,
    pick,
    downloadDesign,
    share,
    fullScreen,
  } = model;

  // A locked design shakes and says so (reference qrstyle): the pick itself is today's.
  const press = (styleId: string, locked: boolean, el: HTMLElement) => {
    pick(styleId);
    if (locked) shake(el);
  };
  const lockMark = (
    <span className="dpq-lk">
      <NavIcon name="lock" />
    </span>
  );
  const items = designs ? groupDesigns(designs).flatMap((g) => g.items) : [];

  return (
    <div className="dpq-controls">
      <div className="dpq-field">
        <span className="dpq-lab">
          <span id={`${id}-styles`}>Style</span>
          {showsProNote(profile.plan, !!designs) && (
            <span className="dpq-lock">
              <NavIcon name="lock" />
              More styles on Pro
            </span>
          )}
        </span>
        <div className="dpq-styles" role="group" aria-label="QR style">
          {QR_STYLES.map((option) => (
            <button
              key={option.id}
              id={`${id}-${option.id}`}
              type="button"
              className="dpq-stylebtn"
              aria-pressed={viewing === option.id}
              aria-label={styleLabel(option.name, false)}
              title={option.name}
              onClick={(e) => press(option.id, false, e.currentTarget)}
            >
              <span
                className="dpq-swatch"
                style={{ background: frameCss(option.frame) }}
                aria-hidden="true"
              />
            </button>
          ))}
          {items.map((option) => (
            <button
              key={option.id}
              id={`${id}-${option.id}`}
              type="button"
              className="dpq-stylebtn"
              aria-pressed={viewing === option.id}
              aria-label={styleLabel(option.name, option.locked)}
              title={option.name}
              onClick={(e) => press(option.id, option.locked, e.currentTarget)}
            >
              {brokenThumbs.has(option.id) ? (
                <span className="dpq-swatch dpq-swatch-blank" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- a private image from the API
                <img
                  className="dpq-thumb"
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
              {option.locked && lockMark}
            </button>
          ))}
        </div>
        {designsFailed && (
          <p role="alert" className="dpq-hint">
            The Pro designs couldn’t be loaded, so only your free styles are
            listed. Please reload to try again.
          </p>
        )}
      </div>
      {previewing && design && (
        <div className="dpq-locked">
          <h2>{design.name}</h2>
          <p>
            This is a preview of a Pro design. It doesn’t lead to your page yet.
            Upgrade to Pro to print, download or show it.
          </p>
          <div className="dpq-acts">
            <Link
              className="dpq-pill dpq-pill-p"
              href="/dashboard/settings#pro"
            >
              Upgrade to use this design
            </Link>
            <button
              type="button"
              className="dpq-pill dpq-pill-plain"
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
            </button>
          </div>
        </div>
      )}
      {/* The one live region, always mounted: a Pro design's note, a saved style, a copied link. */}
      <p role="status" className="dpq-status" data-testid="qr-status">
        {saved}
      </p>
      <p className="dpq-link">{label}</p>
      {!previewing && (
        <div className="dpq-acts">
          {/* A design is shown from the picture the API drew: until it has, full screen is blank. */}
          <Action
            tone="k"
            icon="phone"
            disabled={design !== null && !art.ready}
            onClick={() => void fullScreen()}
          >
            Show full screen
          </Action>
          <Action
            tone="p"
            icon="down"
            onClick={() => void (design ? downloadDesign() : share())}
          >
            {design ? 'Download image' : 'Share image'}
          </Action>
          <Action tone="plain" icon="print" onClick={onPrint}>
            Print card
          </Action>
          <Action tone="ghost" icon="copy" onClick={copyLink}>
            Copy link
          </Action>
        </div>
      )}
    </div>
  );
}
