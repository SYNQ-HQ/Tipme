import type { MouseEventHandler, ReactNode } from 'react';
import type { EmbedColour } from '@tipme/contracts';
import { Wordmark as Logo } from '@/components/brand';

// The tip button, badge and card as a website shows them (public API step 7, board #/button-links
// B2–B3; styles in app/embed/embed.css). Drawn by the /embed/<handle> page and by the builder's
// preview, so the preview is the real thing.

const COLOUR_CLASS: Record<EmbedColour, string> = {
  purple: '',
  black: ' k',
  white: ' w',
};

export function Heart() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.1 5.3 3 1.7-1.9 3.2-3 5.3-3 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" />
    </svg>
  );
}

/** The TipMe wordmark in type ("tip" + "me"), named for screen readers. */
export function Wordmark({ className = 'tw-wm' }: { className?: string }) {
  return (
    <span className={className} role="img" aria-label="TipMe">
      tip<span>me</span>
    </span>
  );
}

type Opens = {
  href: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
};

/** The classic button. `rel="opener"`: the tip page's receipt may send tipme:paid back. */
export function EmbedButton({
  label,
  colour,
  href,
  onClick,
}: Opens & { label: string; colour: EmbedColour }) {
  return (
    <a
      className={`tmb${COLOUR_CLASS[colour]}`}
      href={href}
      target="_blank"
      rel="opener"
      onClick={onClick}
    >
      <Heart />
      {label}
    </a>
  );
}

/** The small badge: "Tip on tipme". */
export function EmbedBadge({
  handle,
  colour,
  href,
  onClick,
}: Opens & { handle: string; colour: EmbedColour }) {
  return (
    <a
      className={`tmg${COLOUR_CLASS[colour]}`}
      href={href}
      target="_blank"
      rel="opener"
      onClick={onClick}
      aria-label={`Tip ${handle} on TipMe`}
    >
      <Heart />
      <span>
        Tip on{' '}
        <span className="tw-wm">
          tip<span>me</span>
        </span>
      </span>
    </a>
  );
}

/** A button that can't be pressed: the page isn't taking tips, or there is none. */
export function EmbedButtonOff({ children }: { children: string }) {
  return (
    <span className="tmb off" role="status">
      {children}
    </span>
  );
}

export function EmbedFoot({ fresh = false }: { fresh?: boolean }) {
  return (
    <div className="tw-foot">
      <span>Opens TipMe in a new window.</span>
      {fresh ? <Logo className="tw-logo" /> : <Wordmark />}
    </div>
  );
}

/** Who is tipped: the public photo (or the initial) and the name. */
export function EmbedWho({
  displayName,
  handle,
  photo,
}: {
  displayName: string;
  handle: string;
  photo: string | null;
}) {
  const initial = Array.from(displayName.trim())[0]?.toUpperCase() ?? '';
  return (
    <div className="tw-who">
      <span className="tw-av" aria-hidden="true">
        {photo ? (
          // A plain image from TipMe's own API: no optimiser request, no referrer sent.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" referrerPolicy="no-referrer" />
        ) : (
          initial
        )}
      </span>
      <span>
        <b>{displayName}</b>
        <small>@{handle}</small>
      </span>
    </div>
  );
}

/**
 * The inline card's frame; `role` "status" for the thank-you, so it is announced. `fresh` is the
 * redesigned tip page's look (owner, 27 Dec 2026): the person on lilac, what you do on a white card
 * inside it. It is never taller than today's card, whose height people's websites already carry.
 */
export function EmbedCard({
  dark,
  status = false,
  fresh = false,
  who,
  children,
}: {
  dark: boolean;
  status?: boolean;
  fresh?: boolean;
  /** Who is tipped, when there is somebody. */
  who?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className={`tmc${fresh ? ' tmr' : ''}${dark ? ' dk' : ''}`}
      role={status ? 'status' : undefined}
    >
      {who}
      {fresh ? <div className="tw-in">{children}</div> : children}
      <EmbedFoot fresh={fresh} />
    </div>
  );
}

/** The card's message: "Thank you.", "Tips are paused here." or "No tip page here." */
export function EmbedSay({ big, line }: { big: string; line: string }) {
  return (
    <div className="tw-say">
      <b>{big}</b>
      <span>{line}</span>
    </div>
  );
}

/** ₦ and whole naira, as the board writes amounts (₦5,000). */
export const nairaLabel = (minor: number) =>
  `₦${new Intl.NumberFormat('en').format(Math.floor(minor / 100))}`;
