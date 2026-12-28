'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { frameCss, QR_STYLES } from '@/lib/qr-render';
import { artSrc } from '@/lib/qr-art-client';
import { groupDesigns } from '@/lib/qr-groups';
import { showsProNote, styleLabel } from '@/lib/poster-qr';
import { CARD_COLOURS, CODE_COLOURS } from '@/lib/qr-look';
import { shake } from '../effects';
import { NavIcon, type NavIconName } from '../nav-icons';
import type { useQr } from '@/app/dashboard/qr/use-qr';
import { developerHref } from '@/lib/developers/developer-paths';
import { useDeveloperOpen } from '@/lib/developers/use-developer-open';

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
 * the Pro designs), so the code a person picks is the one the page already saves. Above them is
 * "Which link?" (the page or one of its campaigns); below, Colours, Card and the lettering switch
 * (saved on the profile), and "SVG for print" beside the download. The card colour and the
 * lettering are the paper card's, so they hold for every style.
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
  // Only in the poster dashboard; the link shows only while Developers does.
  const developersOpen = useDeveloperOpen();
  const {
    id,
    profile,
    targets,
    target,
    setTarget,
    codeColour,
    paper,
    lettered,
    chooseCodeColour,
    chooseCardColour,
    setLettering,
    downloadSvg,
    label,
    listed,
    waiting,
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
  const items = groupDesigns(listed).flatMap((g) => g.items);

  return (
    <div className="dpq-controls">
      <div className="dpq-field">
        <label className="dpq-lab" htmlFor={`${id}-which`}>
          Which link?
        </label>
        <select
          id={`${id}-which`}
          className="dpq-select"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          {targets.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
        <span className="dpq-hint">
          Use a campaign to see which place brings in tips.
        </span>
      </div>
      <div className="dpq-field">
        <span className="dpq-lab">
          <span id={`${id}-styles`}>Style</span>
          {showsProNote(profile.plan, items.length > 0) && (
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
              disabled={waiting}
              onClick={(e) => press(option.id, option.locked, e.currentTarget)}
            >
              {waiting || brokenThumbs.has(option.id) ? (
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
      {/* The look (reference Colours, Card and the switch). The card and the lettering are the paper
          card's, so they hold for a design too. */}
      <div className="dpq-field">
        <span className="dpq-lab">Colours</span>
        <div className="dpq-swatches" role="group" aria-label="Code colours">
          {CODE_COLOURS.map((option) => (
            <button
              key={option.id}
              type="button"
              className="dpq-swbtn"
              // Nothing saved is the reference's default, black with purple corners.
              aria-pressed={
                design
                  ? design.kind !== 'photo' && codeColour === option.id
                  : (codeColour ?? 'classic') === option.id
              }
              aria-label={option.label}
              disabled={design?.kind === 'photo'}
              style={{ background: option.swatch }}
              onClick={() => void chooseCodeColour(option.id)}
            />
          ))}
        </div>
      </div>
      <div className="dpq-field">
        <span className="dpq-lab">Card</span>
        <div className="dpq-swatches" role="group" aria-label="Card colour">
          {CARD_COLOURS.map((option) => (
            <button
              key={option.id}
              type="button"
              className="dpq-swbtn"
              aria-pressed={paper.card.id === option.id}
              aria-label={option.label}
              style={{ background: option.swatch }}
              onClick={() => void chooseCardColour(option.id)}
            />
          ))}
        </div>
      </div>
      <div className="dpq-switchrow">
        <span id={`${id}-letters`} className="dpq-lab">
          Show “Scan to tip” and my handle
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={lettered}
          aria-labelledby={`${id}-letters`}
          className="dpq-sw"
          onClick={() => void setLettering(!lettered)}
        />
      </div>
      {design?.kind === 'photo' && (
        <p className="dpq-hint">
          The photo mosaic keeps your photo’s own colours.
        </p>
      )}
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
          {/* A free style's code is a vector; a design is the server's picture, so has none. */}
          {!design && (
            <Action tone="plain" icon="down" onClick={downloadSvg}>
              SVG for print
            </Action>
          )}
          {/* Public API step 7: the tip button builder opens on its QR tab, with a way back here. */}
          {developersOpen && (
            <Link
              className="dpq-pill dpq-pill-plain"
              href={`${developerHref.button}?from=qr&tab=qr`}
            >
              <NavIcon name="code" />
              Tip button for your website
            </Link>
          )}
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
