'use client';
import Link from 'next/link';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { WHATS_NEW, type NavLink } from '@/lib/dashboard-nav';

/** The dot beside a link, with its words for screen readers. */
export function Dot({ words }: { words: string }) {
  return (
    <i className="dr-dot">
      <span className="sr-only"> ({words})</span>
    </i>
  );
}

/** The More sheet's list: every page the phone menu lacks. */
export function MoreLinks({
  more,
  needsFix,
  newUpdates,
  onClose,
}: {
  more: readonly NavLink[];
  needsFix: ReadonlySet<string>;
  newUpdates: boolean;
  onClose: () => void;
}) {
  return (
    <ul className="dr-morelist">
      {more.map((link) => (
        <li key={link.href}>
          <Link href={link.href} onClick={onClose}>
            <span>
              {link.label}
              {needsFix.has(link.href) ? (
                <Dot words="needs your attention" />
              ) : (
                link.href === WHATS_NEW &&
                newUpdates && <Dot words="new updates" />
              )}
            </span>
            <NavIcon name="chev" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
