'use client';
import Link from 'next/link';
import type { NotificationView } from '@tipme/contracts';
import { AmountText } from '@/components/dashboard-poster/hidden-amount';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { tipWhen } from '@/lib/poster-tips';
import { noticeHref, noticeIcon } from '@/lib/redesign-menu';
import { Bone } from './parts';

/**
 * What the bell's sheet holds in the redesign (batch 4, approved 24 Dec 2026). The bell itself
 * (notification-bell.tsx) reads the list, marks it read and keeps the sheet; this draws it.
 */
export function Notices({
  all,
  failed,
  needsRecoveryEmail,
  now,
  onRetry,
  onLeave,
}: {
  /** Null until the list has loaded. */
  all: readonly NotificationView[] | null;
  failed: boolean;
  needsRecoveryEmail: boolean;
  now: number;
  onRetry: () => void;
  /** A link was followed: the sheet closes. */
  onLeave: () => void;
}) {
  return (
    <>
      {needsRecoveryEmail && (
        <div className="dr-menu-slip dr-menu-slip--act">
          <b>Add a recovery email</b>
          <span>So you can get back in if you lose your email.</span>
          <Link
            className="dr-btn dr-btn--black dr-btn--small"
            href="/dashboard/settings#recovery"
            onClick={onLeave}
          >
            Add it
          </Link>
        </div>
      )}
      {failed ? (
        <div role="alert">
          <p className="dr-menu-ask">
            They didn’t load. Check your connection and try again.
          </p>
          <button
            type="button"
            className="dr-btn dr-btn--black dr-btn--full"
            onClick={onRetry}
          >
            Try again
          </button>
        </div>
      ) : all === null ? (
        <div role="status" className="dr-notices__wait">
          <span className="sr-only">Loading your notifications</span>
          {[1, 2, 3, 4].map((n) => (
            <Bone key={n} height={52} />
          ))}
        </div>
      ) : all.length === 0 ? (
        <p className="dr-menu-ask">
          Nothing yet. Tips and withdrawals show here.
        </p>
      ) : (
        <ul className="dr-notices">
          {all.map((n) => (
            <li key={n.id}>
              <Row n={n} now={now} onLeave={onLeave} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Row({
  n,
  now,
  onLeave,
}: {
  n: NotificationView;
  now: number;
  onLeave: () => void;
}) {
  const href = noticeHref(n);
  const inner = (
    <>
      <i>
        <NavIcon name={noticeIcon(n.kind)} />
      </i>
      <span>
        {/* The server writes amounts into both, so both hide them. */}
        <b>
          <AmountText text={n.title} />
          {!n.read && <span className="sr-only">, new</span>}
        </b>
        <span className="dr-noticerow__body">
          <AmountText text={n.body} />
        </span>
        <small>{tipWhen(n.createdAt, now)}</small>
      </span>
      {href && <NavIcon name="chev" />}
    </>
  );
  const unread = n.read ? undefined : '';
  return href ? (
    <Link
      className="dr-noticerow"
      href={href}
      data-unread={unread}
      onClick={onLeave}
    >
      {inner}
    </Link>
  ) : (
    <div className="dr-noticerow" data-unread={unread}>
      {inner}
    </div>
  );
}
