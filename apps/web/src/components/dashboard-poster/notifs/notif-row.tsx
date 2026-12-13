import Link from 'next/link';
import type { NotificationView } from '@tipme/contracts';
import { notificationLink } from '@/lib/notification-link';
import { notifIcon, notifWhen, type NotifIcon } from '@/lib/poster-notifs';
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
 * icon tile, the title in bold, the body, and when. A row with a next step is a link (flag S8);
 * one before its read POST carries the lilac tint.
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
  const link = notificationLink(n.kind, n.givingOrganisationId);
  const inner = (
    <>
      <span className="dpnt-ico" data-icon={notifIcon(n.kind)}>
        <NavIcon name={ICON[notifIcon(n.kind)]} />
      </span>
      <span className="dpnt-txt">
        <b>{n.title}</b>
        <small>{n.body}</small>
        <small className="dpnt-when">{notifWhen(n.createdAt, now)}</small>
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
          data-unread={n.read ? undefined : ''}
        >
          {inner}
        </Link>
      ) : (
        <div className="dpnt-item" data-unread={n.read ? undefined : ''}>
          {inner}
        </div>
      )}
    </li>
  );
}
