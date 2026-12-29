import type { ReactNode } from 'react';
import Link from 'next/link';
import type { PublicGivingPage } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { GivingLook } from '@/components/giving/giving-look';
import { giftLook } from '@/lib/pub-look';
import { GiveForm } from './give-form';
import { PubFrame } from './pub-frame';
import { PubGiveStyles } from './pub-give-styles';
import { PubOrg } from './pub-org';
import { pubButton } from './pub-parts';
import { PubQuiet } from './pub-quiet';

// The redesigned giving page (batch 11, approved on the review board, 27 Dec 2026), behind the
// public_redesign switch. It takes exactly what today's page read. An organisation's own style keeps
// its colours and letters; the order and sizes are the redesign's.

function Frame({
  organisation,
  children,
}: {
  organisation?: PublicGivingPage['organisation'];
  children: ReactNode;
}) {
  const look = organisation ? giftLook(organisation) : null;
  return (
    <PubFrame tone="lilac" label="give">
      <PubGiveStyles />
      {look && (
        <GivingLook look={{ css: look.css, fontPreload: look.preload }} />
      )}
      {children}
    </PubFrame>
  );
}

const wondering = (
  <div className="pub-one__heart">
    <HeartButton mood="wonder" />
  </div>
);

export function GivePage({
  page,
  logoSrc,
  coverSrc,
  qr,
}: {
  page: PublicGivingPage;
  /** Ready URLs (givingImageSource), or null. */
  logoSrc: string | null;
  coverSrc: string | null;
  /** Opened from a printed code: kept on the way to another branch, and sent with the gift. */
  qr: boolean;
}) {
  const { organisation, branch } = page;
  const { name, slug, takingGifts, paymentsHeld, verified } = organisation;
  // One message whatever the reason, so nothing about why is said.
  if (!takingGifts && !paymentsHeld)
    return (
      <Frame organisation={organisation}>
        <PubQuiet
          title={`${name} isn’t taking gifts yet`}
          heart={
            <>
              {wondering}
              <div className="pub-mini pub-mini--in pub-one__who">
                <PubOrg name={name} src={logoSrc} />
                <b>{name}</b>
              </div>
            </>
          }
        >
          Please check back later.
        </PubQuiet>
      </Frame>
    );
  return (
    <Frame organisation={organisation}>
      {coverSrc && (
        <div className="pub-gcover">
          {/* Served at its final size by the API: the optimiser has no part in it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={coverSrc} alt="" width={1200} height={400} />
        </div>
      )}
      <div className="pub-two pub-two--tip">
        <section
          className="pub-who"
          aria-label={name}
          {...(coverSrc ? {} : { 'data-bare': '' })}
        >
          <PubOrg name={name} src={logoSrc} />
          <h1 data-long={name.length > 24 || undefined}>{name}</h1>
          {(branch || verified) && (
            <p className="pub-gwhere">
              {branch && (
                <span>
                  {branch.name}, {branch.city}
                </span>
              )}
              {verified && (
                <span>
                  <NavIcon name="check" />
                  {GIVING_COPY.verified}
                </span>
              )}
              {branch && (
                <Link
                  className="pub-link"
                  href={`/give/${slug}${qr ? '?src=qr' : ''}`}
                >
                  Another branch
                </Link>
              )}
            </p>
          )}
        </section>
        <aside aria-label={`Give to ${name}`}>
          {paymentsHeld ? (
            <section className="pub-card">
              <h2>Paying online opens here soon</h2>
              <p className="pub-lede">Please check back later.</p>
            </section>
          ) : (
            <GiveForm page={page} source={qr ? 'qr' : 'link'} />
          )}
        </aside>
      </div>
    </Frame>
  );
}

/** An address with no organisation behind it. */
export function GiveNotFound() {
  return (
    <Frame>
      <PubQuiet
        title="We can’t find that organisation"
        heart={wondering}
        actions={
          <Link className={pubButton('go')} href="/">
            {GIVING_COPY.page.goToTipMe}
          </Link>
        }
      >
        {GIVING_COPY.page.notFoundHelp}
      </PubQuiet>
    </Frame>
  );
}

/** TipMe couldn't look the page up. A plain link, so it works without scripts and asks again. */
export function GiveDidNotLoad({ href }: { href: string }) {
  return (
    <Frame>
      <PubQuiet
        title={GIVING_COPY.page.unreachableTitle}
        actions={
          <>
            <a className={pubButton('go')} href={href}>
              Try again
            </a>
            <Link className={pubButton()} href="/">
              {GIVING_COPY.page.goToTipMe}
            </Link>
          </>
        }
      >
        We couldn’t load this page. Nothing was sent, and no money was taken.
      </PubQuiet>
    </Frame>
  );
}
