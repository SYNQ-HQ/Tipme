import Link from 'next/link';
import type { ReactNode } from 'react';
import type { NotificationView } from '@tipme/contracts';
import { notificationLink } from '@/lib/notification-link';
import {
  notifIcon,
  notifTapHint,
  notifWhen,
  type NotifIcon,
} from '@/lib/poster-notifs';
import { AmountText } from '../hidden-amount';
import { NavIcon, type NavIconName } from '../nav-icons';

// The heart is the nav's Tips icon; the others carry their own names.
const ICON: Record<NotifIcon, NavIconName> = {
  heart: 'tips',
  withdraw: 'withdraw',
  cal: 'cal',
  bell: 'bell',
};

/**
 * One row of the notifications sheet (reference .nitem 368–375, notifSheet 1911–1916): a black 38px
 * icon tile, the title in bold, the body, and when. A row with a next step is a link (flag S8) and
 * says where a tap goes ("Opens Settings › Getting paid", owner 13 Dec), inside the link so its
 * name includes it; one before its read POST carries the lilac tint.
 */
export function NotifRow({
  n,
  now,
  onNavigate,
}: {
  n: NotificationView;
  now: Date;
  /** A link was followed: the sheet closes, as the More sheet does. */
  onNavigate?: () => void;
}) {
  const link = notificationLink(n.kind, n.givingOrganisationId, n.businessId);
  const inner = (go?: ReactNode) => (
    <>
      <span className="dpnt-ico" data-icon={notifIcon(n.kind)}>
        <NavIcon name={ICON[notifIcon(n.kind)]} />
      </span>
      <span className="dpnt-txt">
        {/* The server writes amounts into both (a tip, a week's total, a hold): hidden with the rest. */}
        <b>
          <AmountText text={n.title} />
        </b>
        <small>
          <AmountText text={n.body} />
        </small>
        <small className="dpnt-when">{notifWhen(n.createdAt, now)}</small>
        {go}
      </span>
    </>
  );
  return (
    <li>
      {link ? (
        <Link
          href={link.href}
          className="dpnt-item"
          onClick={onNavigate}
          onNavigate={(event) => {
            // Business → Plan is a part of its page's address, which a client-side move changes
            // without telling the page: the browser follows it itself.
            if (!link.href.endsWith('#plan')) return;
            event.preventDefault();
            window.location.assign(link.href);
          }}
          data-unread={n.read ? undefined : ''}
        >
          {inner(<TapHint hint={notifTapHint(link.href)} />)}
        </Link>
      ) : (
        <div className="dpnt-item" data-unread={n.read ? undefined : ''}>
          {inner()}
        </div>
      )}
    </li>
  );
}

/**
 * Where a tap goes. The › between page and section is drawn, not read: a screen reader hears
 * "Opens Settings, Getting paid".
 */
function TapHint({ hint }: { hint: string | null }) {
  if (!hint) return null;
  const [page, ...rest] = hint.split(' › ');
  return (
    <small className="dpnt-go">
      {page}
      {rest.map((part) => (
        <span key={part}>
          <span aria-hidden="true"> › </span>
          <span className="sr-only">, </span>
          {part}
        </span>
      ))}
    </small>
  );
}
