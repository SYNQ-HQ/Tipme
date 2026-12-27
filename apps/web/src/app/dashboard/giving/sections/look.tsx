'use client';
import type { ReactNode } from 'react';
import {
  STUDIO_ACCENTS,
  STUDIO_STYLE_IDS,
  STUDIO_STYLES,
  type GivingBranchRow,
  type GivingCategoryRow,
  type GivingOrganisationDetail,
  type PublicGivingPage,
  type StudioCuratedAccentId,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce, CURRENT_FEE_POLICY } from '@tipme/domain';
import { Button, StateLine } from '@tipme/ui';
import { GiveForm } from '@/components/giving/give-form';
import { GivingHeader } from '@/components/giving/giving-header';
import { GivingLook } from '@/components/giving/giving-look';
import { GivingUnavailable } from '@/components/giving/giving-unavailable';
import { usePrivateLogo } from '@/lib/business/logo';
import { givingLook } from '@/lib/giving/giving-look-css';
import { givingImagePreviewPath } from '@/lib/giving/setup-api';
import type { SectionProps } from '../giving-shell';
import { WaitsLine } from '../waits-on-verification';
import { ACCENTS, useGivingLook } from './use-giving-look';
import '@/components/giving/giving.css';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.look;

/**
 * What the public read (Task 8) would answer for this organisation, built from the admin's own
 * reads: the organisation-wide categories givers see, no branch chosen, the platform's minimum.
 */
function previewPage(
  organisation: GivingOrganisationDetail,
  categories: GivingCategoryRow[],
  branches: GivingBranchRow[],
  look: PublicGivingPage['organisation']['look'],
  open: boolean,
): PublicGivingPage {
  const verified = organisation.status === 'verified';
  // The picker shows first while branches are in force and one is open (Task 8's rule).
  const places = branchesInForce(organisation)
    ? branches.filter((branch) => !branch.closed)
    : [];
  return {
    organisation: {
      slug: organisation.slug,
      name: organisation.name,
      logoPath: null,
      coverPath: null,
      verified,
      takingGifts: verified || open,
      look,
    },
    branch: null,
    branches:
      places.length > 0
        ? places.map(({ slug, name, city }) => ({ slug, name, city }))
        : null,
    category: null,
    categories: categories
      .filter((c) => !c.hidden && !c.archived && !c.branchId)
      .map(({ slug, name, icon }) => ({ slug, name, icon })),
    askName: organisation.askName,
    asksPurpose: organisation.otherAsksPurpose,
    quickPicksMinor: organisation.quickPicksMinor,
    minMinor: CURRENT_FEE_POLICY.minTipMinor.toString(),
    maxMinor: null,
    canonicalPath: organisation.links.page,
  };
}

/**
 * The giving page itself, as `/give/<org>` draws it (Task 9's components and its Studio token
 * path), in a frame: a picture of the page, so it is inert and hidden from screen readers (the
 * caption says what it is). The logo and cover come through the admin's own read (ruling G-R14).
 */
export function LookPreview({
  organisation,
  categories,
  branches,
  look,
  asOpen = false,
  caption,
}: {
  organisation: GivingOrganisationDetail;
  categories: GivingCategoryRow[];
  branches: GivingBranchRow[];
  look: PublicGivingPage['organisation']['look'];
  /** Drawn as it will be once it takes gifts, whether or not it does yet. */
  asOpen?: boolean;
  /** Under it, instead of today's words. */
  caption?: ReactNode;
}) {
  const logo = usePrivateLogo(
    givingImagePreviewPath(organisation.id, 'logo'),
    organisation.logoPath,
  );
  const cover = usePrivateLogo(
    givingImagePreviewPath(organisation.id, 'cover'),
    organisation.coverPath,
  );
  const page = previewPage(organisation, categories, branches, look, asOpen);
  const styled = givingLook(look, organisation.name);
  return (
    <figure className="giving-preview">
      <GivingLook look={styled} />
      <div
        className="giving-public giving-preview__page"
        data-look={look.style}
        data-mode={styled.mode}
        style={styled.tokens}
        aria-hidden="true"
        inert
        data-testid="giving-look-preview"
      >
        <div className="giving-public__sheet">
          <GivingHeader
            name={organisation.name}
            verified={page.organisation.verified}
            logoSrc={logo}
            coverSrc={cover}
            branch={null}
          />
          {page.organisation.takingGifts ? (
            // A fresh form for each look, so its first step is always what a giver meets.
            <GiveForm
              key={`${look.style}-${look.accent}`}
              page={page}
              source="link"
              giveEnabled={false}
            />
          ) : (
            <GivingUnavailable organisation={{ name: organisation.name }} />
          )}
        </div>
      </div>
      <figcaption className="tm-hint">
        {caption ?? (
          <>
            <strong>{WORDS.preview}.</strong> {WORDS.previewNote}
          </>
        )}
      </figcaption>
    </figure>
  );
}

/**
 * Look (spec §9a, ruling G-R11): one of Page Studio's curated styles, never a colour. Free has
 * Classic only; the other styles and the accents are Giving Pro (the API refuses them on Free).
 */
export function LookSection({ organisation, onChange }: SectionProps) {
  const {
    id,
    pro,
    current,
    choice,
    setChoice,
    categories,
    branches,
    line,
    busy,
    save,
  } = useGivingLook({ organisation, onChange });

  return (
    <div className="giving-look">
      <p className="tm-hint">{WORDS.lead}</p>
      {!pro && <p className="tm-hint">{WORDS.proOnly}</p>}
      <fieldset className="giving-look__styles">
        <legend>{WORDS.style}</legend>
        {STUDIO_STYLE_IDS.map((style) => {
          const locked = !pro && style !== 'classic';
          return (
            <label key={style} className="giving-look__style">
              <input
                type="radio"
                name={`${id}-style`}
                value={style}
                checked={choice.style === style}
                disabled={locked}
                aria-describedby={locked ? `${id}-pro` : undefined}
                onChange={() => setChoice((c) => ({ ...c, style }))}
              />
              <span className="giving-look__name">
                {STUDIO_STYLES[style].name}
                <small>{locked ? WORDS.pro : STUDIO_STYLES[style].mood}</small>
              </span>
            </label>
          );
        })}
      </fieldset>
      <span id={`${id}-pro`} hidden>
        {WORDS.proOnly}
      </span>
      {pro && (
        <div className="tm-field giving-look__accent">
          <label htmlFor={`${id}-accent`}>{WORDS.accent}</label>
          <select
            id={`${id}-accent`}
            className="tm-input"
            value={choice.accent ?? ''}
            onChange={(event) =>
              setChoice((c) => ({
                ...c,
                accent: (event.target.value ||
                  null) as StudioCuratedAccentId | null,
              }))
            }
          >
            <option value="">{WORDS.accentDefault}</option>
            {ACCENTS.map((accent) => (
              <option key={accent} value={accent}>
                {STUDIO_ACCENTS[accent].name}
              </option>
            ))}
          </select>
        </div>
      )}
      <LookPreview
        organisation={organisation}
        categories={categories}
        branches={branches}
        look={choice}
      />
      {organisation.status === 'pending' && (
        <WaitsLine organisation={organisation}>
          {WORDS.waits(organisation.name)}
        </WaitsLine>
      )}
      <div className="business-details__send">
        <Button
          variant="secondary"
          disabled={
            busy ||
            (choice.style === current.style && choice.accent === current.accent)
          }
          onClick={() => void save()}
        >
          {busy ? COPY.saving : WORDS.save}
        </Button>
        <StateLine tone={line.tone}>{line.text}</StateLine>
      </div>
    </div>
  );
}
