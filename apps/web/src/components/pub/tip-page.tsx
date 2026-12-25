import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  SOCIAL_PLATFORMS,
  linkHandle,
  linksFromLegacy,
  type PublicCampaignPage,
  type PublicProfile,
  type PublicStaffTipPage,
  type SocialLink,
} from '@tipme/contracts';
import { ProBadge } from '@tipme/ui';
import { PubFace } from './pub-face';
import { PubFrame } from './pub-frame';
import { PubTipStyles } from './pub-tip-styles';
import { pubButton } from './pub-parts';
import { ReportCard, ReportLink, TipReporting } from './tip-report';

// The redesigned tip page (approved on the review board, 25 Dec 2026), behind the dashboard_redesign
// switch: a person's page, a campaign's page and a staff member's page at a business. Each takes
// exactly what today's page read; pages with a Page Studio design keep their own look.

/** The cover, the person, and the form beside them (under them on a phone). */
function TipPage({
  label,
  cover,
  who,
  panel,
  about,
  foot,
}: {
  label: string;
  cover: ReactNode;
  who: ReactNode;
  panel: ReactNode;
  /** Names the form for a screen reader. */
  about: string;
  foot: ReactNode;
}) {
  return (
    <PubFrame tone="lilac" label={label} foot={foot}>
      <PubTipStyles />
      {cover}
      <div className="pub-two pub-two--tip">
        {who}
        <aside aria-label={about} data-tip-panel>
          {panel}
        </aside>
      </div>
    </PubFrame>
  );
}

const external = {
  // Links people typed: `ugc` tells search engines so, as well as not following them.
  rel: 'noopener noreferrer nofollow ugc',
  target: '_blank',
} as const;
const NewTab = () => <span className="sr-only"> (opens in a new tab)</span>;

function Links({
  profile,
  firstName,
}: {
  profile: PublicProfile;
  firstName: string;
}) {
  const links: SocialLink[] = profile.links ?? linksFromLegacy(profile.socials);
  const featured = links.find((link) => link.featured);
  const rest = links.filter((link) => link !== featured);
  if (links.length === 0 && !profile.phone && !profile.email) return null;
  return (
    <ul className="pub-pills" aria-label={`Find ${firstName} elsewhere`}>
      {featured && (
        <li data-featured>
          <a href={featured.url} {...external}>
            {SOCIAL_PLATFORMS[featured.platform].featured}
            <NewTab />
          </a>
        </li>
      )}
      {rest.map((link) => {
        const { label } = SOCIAL_PLATFORMS[link.platform];
        const handle = linkHandle(link);
        return (
          <li key={link.url}>
            <a href={link.url} {...external}>
              {handle ? (
                <>
                  <span className="sr-only">{label}: </span>
                  {handle}
                </>
              ) : (
                label
              )}
              <NewTab />
            </a>
          </li>
        );
      })}
      {profile.phone && (
        <li>
          <a href={`tel:${profile.phone}`}>{profile.phone}</a>
        </li>
      )}
      {profile.email && (
        <li>
          <a href={`mailto:${profile.email}`}>{profile.email}</a>
        </li>
      )}
    </ul>
  );
}

/** A person's own page, or one of their campaigns' pages. */
export function PersonTipPage({
  profile,
  firstName,
  cover,
  panel,
  lead,
  campaign,
  celebrating,
  previewPages,
}: {
  profile: PublicProfile;
  firstName: string;
  cover: ReactNode;
  panel: ReactNode;
  /** Renders nothing: counts the page view. */
  lead: ReactNode;
  campaign: PublicCampaignPage | null;
  /** A moment supporters can add a tip to, only beside a form that can. */
  celebrating: string | null;
  previewPages: boolean;
}) {
  const said = profile.craft ?? profile.note;
  return (
    <TipReporting handle={profile.handle}>
      <TipPage
        label={campaign ? 'campaign' : 'tip'}
        cover={
          <>
            {lead}
            {cover}
          </>
        }
        about={`Tip ${firstName}`}
        who={
          <section className="pub-who" aria-labelledby="pub-name">
            <PubFace
              src={profile.avatarPath}
              name={profile.displayName}
              size={104}
              eager
            />
            <h1
              id="pub-name"
              data-long={profile.displayName.length > 24 || undefined}
            >
              {profile.displayName}
            </h1>
            {/* The username only where there is nothing else to say who this is. */}
            {(profile.role || profile.plan === 'pro' || !profile.bio) && (
              <p className={profile.role ? 'pub-who__does' : 'pub-who__at'}>
                {profile.role ?? `@${profile.handle}`}
                {profile.plan === 'pro' && <ProBadge explain />}
              </p>
            )}
            {profile.bio && <p className="pub-who__bio">{profile.bio}</p>}
            {campaign && (
              <section className="pub-camp" aria-labelledby="pub-camp">
                <h2 id="pub-camp">{campaign.headline}</h2>
                {campaign.description && <p>{campaign.description}</p>}
              </section>
            )}
            <Links profile={profile} firstName={firstName} />
            {/* `profile-celebration`: the form hides it if tipping closes while the page is open. */}
            {celebrating && (
              <p className="pub-said profile-celebration">
                Celebrating {firstName}’s {celebrating}
              </p>
            )}
            {said && <p className="pub-said">{said}</p>}
          </section>
        }
        panel={
          <>
            {panel}
            <ReportCard />
          </>
        }
        foot={
          <>
            {campaign && (
              <>
                <span>Tips go to {firstName}.</span>
                <Link href={`/@${profile.handle}`}>
                  See {firstName}’s main page
                </Link>
              </>
            )}
            <ReportLink />
            {previewPages && (
              <Link href="/about-preview">Learn about this preview</Link>
            )}
            {profile.plan !== 'pro' && (
              <Link href="/sign-up">Get your own page</Link>
            )}
          </>
        }
      />
    </TipReporting>
  );
}

/** Someone's page at a place they work (`/b/<business>/<place>/<username>`). */
export function StaffTipPage({
  page,
  cover,
  panel,
  someoneElse,
}: {
  page: PublicStaffTipPage;
  cover: ReactNode;
  panel: ReactNode;
  someoneElse: string;
}) {
  const { person, business, location } = page;
  return (
    <TipPage
      label="staff"
      cover={cover}
      about={`Tip ${person.shownName}`}
      who={
        <section className="pub-who" aria-labelledby="pub-name">
          <PubFace
            src={person.avatarPath}
            name={person.shownName}
            size={104}
            eager
          />
          <h1
            id="pub-name"
            data-long={
              person.shownName.length + business.name.length > 24 || undefined
            }
          >
            {person.shownName} at {business.name}
          </h1>
          <p className="pub-who__does">{location.name}</p>
        </section>
      }
      panel={panel}
      foot={<Link href={someoneElse}>Someone else at {location.name}</Link>}
    />
  );
}

/** In place of the form while the person is still setting up payments. */
export function TipsNotReadyYet({
  name,
  someoneElse,
}: {
  name: string;
  /** At a business: the others there. */
  someoneElse?: { href: string; place: string };
}) {
  return (
    <section className="pub-card">
      <h2>{name} can’t take tips just yet</h2>
      <p className="pub-lede">They’re still setting up. Come back soon.</p>
      {someoneElse && (
        <div className="pub-acts">
          <Link className={pubButton()} href={someoneElse.href}>
            Someone else at {someoneElse.place}
          </Link>
        </div>
      )}
    </section>
  );
}
