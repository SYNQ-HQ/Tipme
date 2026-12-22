'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { MyProfile } from '@tipme/contracts';
import { AvatarImage } from '@/components/avatar';
import { usePaidUntil } from '@/components/dashboard/page-card';
import { trackOwnPage } from '@/lib/analytics';
import { hasAvatar } from '@/lib/avatar-source';
import { dateOf } from '@/lib/lagos-time';
import { LowerIcon } from './icons';

/**
 * The page card (reference `.pagecard`): who the page shows, whether it is live, its link with a
 * copy button, and the ways to see it and change it. Pro's paid-until line stays, quietly.
 */
export function ProfileCard({
  profile,
  studioOn,
}: {
  profile: MyProfile;
  studioOn: boolean;
}) {
  const live = profile.pageState === 'live';
  const pro = profile.plan === 'pro';
  const paidUntil = usePaidUntil(pro);
  const [copied, setCopied] = useState('');
  // Rendered only in the browser (Home waits for its reads), so the host is the page's own.
  const host = typeof location === 'undefined' ? 'usetipme.xyz' : location.host;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        `${location.origin}/@${profile.handle}`,
      );
      setCopied('Link copied');
      trackOwnPage('recipient_shared_link', {
        handle: profile.handle,
        surface: 'dashboard',
      });
    } catch {
      setCopied('Couldn’t copy. Select the link and copy it.');
    }
  };
  // A blank name still shows a letter: the handle's (review M-11).
  const first = (profile.displayName.trim() || profile.handle)
    .charAt(0)
    .toUpperCase();
  return (
    <div className="dp-card dp-pagecard">
      <div className="dp-who">
        <span className="dp-av dp-lg" aria-hidden="true">
          {hasAvatar(profile.avatarPath) ? (
            <AvatarImage
              src={profile.avatarPath}
              name={profile.displayName}
              width={84}
              height={84}
              sizes="84px"
            />
          ) : (
            first
          )}
        </span>
        <div>
          <b>
            {profile.displayName}
            {pro && <span className="dp-tag dp-pt">Pro</span>}
          </b>
          <div className="dp-mute">
            @{profile.handle}
            {profile.role?.trim() ? ` · ${profile.role.trim()}` : ''}
          </div>
          {live ? (
            <span className="dp-live">
              <i aria-hidden="true" />
              Your page is live
            </span>
          ) : (
            <span className="dp-tag dp-k">Page offline</span>
          )}
        </div>
      </div>
      {pro && (
        <p className="dp-mute dp-plan">
          {paidUntil ? `Pro, paid until ${dateOf(paidUntil)}` : 'On TipMe Pro'}
        </p>
      )}
      <div className="dp-linkrow">
        <span className="dp-num">
          {host}/@{profile.handle}
        </span>
        <button
          type="button"
          className="dp-iconbtn"
          aria-label="Copy link"
          onClick={() => void copy()}
        >
          <LowerIcon name="copy" />
        </button>
      </div>
      <p role="status" className="dp-mute dp-copied">
        {copied}
      </p>
      <div className="dp-pagebtns">
        {live && (
          <Link className="dp-lpill dp-w" href={`/@${profile.handle}`}>
            See my page
          </Link>
        )}
        {studioOn ? (
          <Link className="dp-lpill" href="/dashboard/studio">
            Design my page
          </Link>
        ) : (
          <Link className="dp-lpill" href="/dashboard/settings">
            Edit my page
          </Link>
        )}
        {/* A gentle way back into setup while the page is offline; never a nag. Not prefetched: the
            done screen's template offer would preload its stylesheet here unused (route-css test). */}
        {!live && !profile.suspended && (
          <Link className="dp-lpill" href="/dashboard/welcome" prefetch={false}>
            Finish setting up
          </Link>
        )}
      </div>
    </div>
  );
}
