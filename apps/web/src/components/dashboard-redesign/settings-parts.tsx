'use client';
import Link from 'next/link';
import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
} from 'react';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import type { MyProfile } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';

import { Avatar } from './frame-view';

// The small pieces Settings is made of, as the approved board draws them.

/** A row that opens something: what it is, and what it is set to now. */
export function SetRow({
  title,
  now,
  after,
  href,
  onClick,
}: {
  title: string;
  now: ReactNode;
  after?: ReactNode;
  href?: string;
  onClick?: () => void;
}) {
  const inside = (
    <>
      <span className="dr-row__words">
        <b>{title}</b>
        <small>{now}</small>
      </span>
      {after}
      <NavIcon name="chev" />
    </>
  );
  // A part of this page is an address on it; anything else is a page of its own.
  if (href !== undefined && !href.startsWith('#'))
    return (
      <Link className="dr-row dr-row--go" href={href}>
        {inside}
      </Link>
    );
  return href !== undefined ? (
    <a className="dr-row dr-row--go" href={href}>
      {inside}
    </a>
  ) : (
    <button type="button" className="dr-row dr-row--go" onClick={onClick}>
      {inside}
    </button>
  );
}

export function Switch({
  title,
  small,
  on,
  disabled,
  onChange,
}: {
  title: string;
  small?: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      role="switch"
      className="dr-switch"
      aria-checked={on}
      aria-labelledby={`${id}-name`}
      aria-describedby={small ? `${id}-small` : undefined}
      disabled={disabled}
      onClick={() => onChange(!on)}
    >
      <span>
        <span id={`${id}-name`}>{title}</span>
        {small && <small id={`${id}-small`}>{small}</small>}
      </span>
      <i aria-hidden="true" />
    </button>
  );
}

export function Field({
  label,
  hint,
  error,
  inputRef,
  ...input
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  inputRef?: Ref<HTMLInputElement>;
} & InputHTMLAttributes<HTMLInputElement>) {
  const own = useId();
  const id = input.id ?? own;
  return (
    <>
      <label className="dr-field" htmlFor={id}>
        {label}
      </label>
      <input
        {...input}
        id={id}
        ref={inputRef}
        className="dr-input"
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint ${id}-problem`}
      />
      {hint && (
        <p id={`${id}-hint`} className="dr-hint">
          {hint}
        </p>
      )}
      <Problem id={`${id}-problem`} text={error} />
    </>
  );
}

export const Problem = ({ id, text }: { id?: string; text?: string }) => (
  <p id={id} className="dr-problem" role="alert">
    {text}
  </p>
);

/** Saved on another device while this was open: what is typed stays until they choose. */
export const Elsewhere = ({
  live,
}: {
  live: { changedElsewhere: boolean; showLatest: () => void };
}) =>
  live.changedElsewhere ? (
    <div className="dr-slip" role="status">
      <b>Changed on another device</b>
      What you’re typing is still here.
      <button
        type="button"
        className="dr-panel__link"
        onClick={live.showLatest}
      >
        Show the latest
      </button>
    </div>
  ) : null;

/** A small job over Settings. */
export function SetSheet({
  title,
  busy,
  onClose,
  children,
  ...back
}: {
  title: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
  labelledBy?: string;
  onBack?: () => void;
  backTo?: string;
}) {
  return (
    <PosterSheet
      open
      onClose={onClose}
      title={title}
      busy={busy}
      {...back}
      className="dr-setsheet"
    >
      {children}
    </PosterSheet>
  );
}

export const Main = ({
  busy,
  children,
  ...rest
}: {
  busy?: boolean;
  children: ReactNode;
  type?: 'submit' | 'button';
  disabled?: boolean;
  onClick?: () => void;
  ref?: Ref<HTMLButtonElement>;
}) => (
  <button
    type="submit"
    {...rest}
    className="dr-btn dr-btn--black dr-btn--full"
    aria-busy={busy}
  >
    {children}
  </button>
);

export const Quiet = ({
  children,
  ...rest
}: {
  children: ReactNode;
  disabled?: boolean;
  onClick?: () => void;
}) => (
  <button type="button" {...rest} className="dr-btn dr-btn--quiet dr-btn--full">
    {children}
  </button>
);

/** The page's photo, or its first letter. */
export const Face = ({ of, size }: { of: MyProfile; size: number }) => (
  <Avatar
    who={{
      name: of.displayName,
      handle: of.handle,
      pro: of.plan === 'pro',
      avatarPath: of.avatarPath ?? null,
    }}
    size={size}
  />
);

const AMOUNT = /(₦\d[\d,]*)/;

/** Words with prices or tip amounts in them: never the person's own money, so nothing is hidden. */
export const Words = ({ of }: { of: string }) =>
  of.split(AMOUNT).map((part, i) =>
    // The odd parts are the amounts.
    i % 2 === 0 ? (
      part
    ) : (
      <span key={i} className="money">
        {part}
      </span>
    ),
  );
