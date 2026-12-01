import { GIVING_COPY } from '@tipme/contracts/copy';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';

/**
 * The top of every giving page (spec §6.1 "Arrive"): the organisation's cover, logo, name and
 * Verified badge, and the branch when the gift is made at one. The badge shows only while TipMe
 * has verified the organisation and it is in good standing (Task 8's `verified`); the words never
 * say licensed, regulated or approved.
 */
export function GivingHeader({
  name,
  verified,
  logoSrc,
  coverSrc,
  branch,
}: {
  name: string;
  verified: boolean;
  /** A ready URL from `givingImageSource`, or null for the initial. */
  logoSrc: string | null;
  coverSrc: string | null;
  branch: { name: string; city: string } | null;
}) {
  return (
    <header className="giving-header" data-testid="giving-header">
      {coverSrc && (
        <div className="giving-header__cover">
          {/* Served at its final size by the API: the optimiser has no part in it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={coverSrc} alt="" width={1200} height={400} />
        </div>
      )}
      <div className="giving-header__who">
        <BusinessLogoTile
          name={name}
          src={logoSrc}
          className="giving-header__logo"
        />
        <div className="giving-header__names">
          <h1 className="giving-header__name">{name}</h1>
          {branch && (
            <p className="giving-header__where">
              {branch.name} · {branch.city}
            </p>
          )}
          {verified && (
            <p className="giving-header__verified">
              <svg
                viewBox="0 0 16 16"
                width="14"
                height="14"
                aria-hidden="true"
                focusable="false"
              >
                <path
                  d="M3.5 8.5l3 3 6-7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              {GIVING_COPY.verified}
            </p>
          )}
        </div>
      </div>
    </header>
  );
}
