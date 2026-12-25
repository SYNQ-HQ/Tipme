'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { MyGivingRoles } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { HatMark } from '@/components/dashboard/hat-mark';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { API_ORIGIN, businessLogoSource } from '@/lib/avatar-source';
import { WHATS_NEW, type NavLink } from '@/lib/dashboard-nav';
import { givingImageSource } from '@/lib/giving/image-source';
import { currentHat, hatHref, type Hat } from '@/lib/hats';
import { hatWords, menuLinks } from '@/lib/redesign-menu';
import { Avatar, type Who } from './frame-view';
import { Dot } from './dot';

const hatKey = (hat: Hat) =>
  hat.kind === 'page'
    ? 'page'
    : hat.kind === 'work'
      ? `work-${hat.memberId}`
      : hat.kind === 'giving'
        ? `giving-${hat.organisationId}`
        : `business-${hat.businessId}`;

/** What the menu needs from the shell, as one value: who is signed in and what they can do. */
export interface AccountMenuData {
  hats: readonly Hat[];
  /** Null while TipMe Giving is off. */
  giving: MyGivingRoles | null;
  /** Business sign-up is open, so a business can be added. */
  canAddBusiness: boolean;
  /** Test mode in words, or null outside it. */
  test: { label: string; sentence: string | null } | null;
  /** The new dashboard's preview switch, for the few people who have it. */
  preview: ReactNode;
  onSignOut: () => void;
}

/**
 * The account menu (batch 4, approved 24 Dec 2026): the person's page, businesses, organisations
 * and workplaces first, then the pages the other menus lack, then Add a business and Sign out. Sound
 * and colour are in Settings only. Links in a dialog, so arrows, Escape and Tab are the browser's.
 */
export function AccountMenu({
  open,
  onClose,
  pathname,
  who,
  more,
  needsFix,
  newUpdates,
  data,
}: {
  open: boolean;
  onClose: () => void;
  pathname: string;
  who: Who | null;
  /** Every page the phone menu lacks. */
  more: readonly NavLink[];
  needsFix: ReadonlySet<string>;
  newUpdates: boolean;
  data: AccountMenuData;
}) {
  const [leaving, setLeaving] = useState(false);
  const asked = useRef<HTMLParagraphElement>(null);
  // The question takes the menu's place, so the keyboard and a screen reader start on it.
  useEffect(() => {
    if (leaving) asked.current?.focus();
  }, [leaving]);
  const close = () => {
    setLeaving(false);
    onClose();
  };
  // Read only in the browser: the dashboard draws there alone, once signed in.
  const search = typeof window === 'undefined' ? '' : window.location.search;
  const here = currentHat([...data.hats], pathname, search);
  return (
    <PosterSheet
      open={open}
      onClose={close}
      title={leaving ? 'Sign out?' : 'Account'}
      className="dr-more"
    >
      {leaving ? (
        <>
          <p ref={asked} tabIndex={-1} className="dr-menu-ask">
            Your page stays live and tips still reach you.
          </p>
          <button
            type="button"
            className="dr-btn dr-btn--black dr-btn--full"
            onClick={() => {
              close();
              data.onSignOut();
            }}
          >
            Sign out
          </button>
          <button
            type="button"
            className="dr-btn dr-btn--quiet dr-btn--full"
            onClick={() => setLeaving(false)}
          >
            Stay signed in
          </button>
        </>
      ) : (
        <>
          {data.test && (
            <p className="dr-menu-slip">
              <b>{data.test.label}.</b> {data.test.sentence}
            </p>
          )}
          <ul className="dr-hats">
            {data.hats.map((hat) => (
              <li key={hatKey(hat)}>
                <HatLink
                  hat={hat}
                  who={who}
                  current={hat === here}
                  onGo={close}
                />
              </li>
            ))}
            {!who && (
              <li>
                <Link
                  className="dr-hat dr-hat--add"
                  href="/dashboard/settings#own-page"
                  onClick={close}
                >
                  <NavIcon name="plus" />
                  <span>
                    <b>Turn on your own page</b>
                    <small>Get tips yourself, with this same sign-in</small>
                  </span>
                </Link>
              </li>
            )}
          </ul>
          <nav aria-label="More pages">
            <ul className="dr-menulinks">
              {menuLinks(more, data.hats).map((link) => (
                <li key={link.href} data-phone={link.phone ? '' : undefined}>
                  <Link href={link.href} onClick={close}>
                    {link.label}
                    {needsFix.has(link.href) ? (
                      <Dot words="needs your attention" />
                    ) : (
                      link.href === WHATS_NEW &&
                      newUpdates && <Dot words="something new" />
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          {data.preview}
          <div className="dr-menuend">
            {data.canAddBusiness && (
              <Link
                className="dr-btn dr-btn--quiet"
                href="/dashboard/business/apply"
                onClick={close}
              >
                Add a business
              </Link>
            )}
            {data.giving && (
              <Link
                className="dr-btn dr-btn--quiet"
                href="/dashboard/giving/register"
                onClick={close}
              >
                {GIVING_COPY.setup.hatAdd}
              </Link>
            )}
            <button
              type="button"
              className="dr-btn dr-btn--quiet"
              onClick={() => setLeaving(true)}
            >
              Sign out
            </button>
          </div>
        </>
      )}
    </PosterSheet>
  );
}

/** One place: a long name stays on one line and ends in "…", with the whole of it in its title. */
function HatLink({
  hat,
  who,
  current,
  onGo,
}: {
  hat: Hat;
  who: Who | null;
  current: boolean;
  onGo: () => void;
}) {
  const name =
    hat.kind === 'page'
      ? (who?.name ?? `@${hat.handle}`)
      : hat.kind === 'work'
        ? hat.businessName
        : hat.name;
  const words = hatWords(hat, who?.pro ?? false);
  return (
    <Link
      className="dr-hat"
      href={hatHref(hat)}
      aria-current={current ? 'true' : undefined}
      onClick={onGo}
    >
      {hat.kind === 'page' && who ? (
        <Avatar who={who} size={44} />
      ) : (
        <HatMark
          initialOf={name}
          name={name}
          logo={
            hat.kind === 'giving'
              ? givingImageSource(hat.logoPath, API_ORIGIN)
              : hat.kind === 'page'
                ? null
                : businessLogoSource(hat.logoPath, API_ORIGIN)
          }
        />
      )}
      <span>
        <b title={name}>{name}</b>
        <small title={words}>{words}</small>
      </span>
      {current && (
        <>
          <NavIcon name="check" />
          <span className="sr-only">, you’re here</span>
        </>
      )}
    </Link>
  );
}
