'use client';
import { useEffect, useId, useState } from 'react';
import {
  STUDIO_ACCENTS,
  STUDIO_STYLE_IDS,
  STUDIO_STYLES,
  type GivingBranchRow,
  type GivingCategoryRow,
  type GivingOrganisationDetail,
  type PublicGivingPage,
  type StudioCuratedAccentId,
  type StudioStyleId,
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
import {
  givingImagePreviewPath,
  listGivingBranches,
  listGivingCategories,
  refusalOf,
  updateGivingLook,
} from '@/lib/giving/setup-api';
import type { SectionProps } from '../giving-shell';
import { WaitsLine } from '../waits-on-verification';
import '@/components/giving/giving.css';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.look;
const ACCENTS = Object.keys(STUDIO_ACCENTS) as StudioCuratedAccentId[];

/**
 * What the public read (Task 8) would answer for this organisation, built from the admin's own
 * reads: the organisation-wide categories givers see, no branch chosen, the platform's minimum.
 */
function previewPage(
  organisation: GivingOrganisationDetail,
  categories: GivingCategoryRow[],
  branches: GivingBranchRow[],
  look: PublicGivingPage['organisation']['look'],
): PublicGivingPage {
  const verified = organisation.status === 'verified';
  // The picker shows first while branches are in force and one is open (Task 8's rule).
  const open = branchesInForce(organisation)
    ? branches.filter((branch) => !branch.closed)
    : [];
  return {
    organisation: {
      slug: organisation.slug,
      name: organisation.name,
      logoPath: null,
      coverPath: null,
      verified,
      takingGifts: verified,
      look,
    },
    branch: null,
    branches:
      open.length > 0
        ? open.map(({ slug, name, city }) => ({ slug, name, city }))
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
function LookPreview({
  organisation,
  categories,
  branches,
  look,
}: {
  organisation: GivingOrganisationDetail;
  categories: GivingCategoryRow[];
  branches: GivingBranchRow[];
  look: PublicGivingPage['organisation']['look'];
}) {
  const logo = usePrivateLogo(
    givingImagePreviewPath(organisation.id, 'logo'),
    organisation.logoPath,
  );
  const cover = usePrivateLogo(
    givingImagePreviewPath(organisation.id, 'cover'),
    organisation.coverPath,
  );
  const page = previewPage(organisation, categories, branches, look);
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
        <strong>{WORDS.preview}.</strong> {WORDS.previewNote}
      </figcaption>
    </figure>
  );
}

/**
 * Look (spec §9a, ruling G-R11): one of Page Studio's curated styles, never a colour. Free has
 * Classic only; the other styles and the accents are Giving Pro (the API refuses them on Free).
 */
export function LookSection({ organisation, onChange }: SectionProps) {
  const id = useId();
  const pro = organisation.plan === 'pro';
  const stored = {
    style: (STUDIO_STYLE_IDS as readonly string[]).includes(
      organisation.studioStyle,
    )
      ? (organisation.studioStyle as StudioStyleId)
      : 'classic',
    accent: (ACCENTS as readonly string[]).includes(
      organisation.studioAccent ?? '',
    )
      ? (organisation.studioAccent as StudioCuratedAccentId)
      : null,
  };
  // Free reads Classic whatever is stored (a lapse keeps a Pro look for a renewal, Task 8).
  const current = pro ? stored : { style: 'classic' as const, accent: null };
  const [choice, setChoice] = useState<{
    style: StudioStyleId;
    accent: StudioCuratedAccentId | null;
  }>(current);
  const [categories, setCategories] = useState<GivingCategoryRow[]>([]);
  const [branches, setBranches] = useState<GivingBranchRow[]>([]);
  const [line, setLine] = useState<{ tone: 'error' | 'status'; text: string }>({
    tone: 'status',
    text: '',
  });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void Promise.all([
      listGivingCategories(organisation.id),
      listGivingBranches(organisation.id),
    ]).then(([categoryList, branchList]) => {
      if (!live) return;
      if (categoryList.ok) setCategories(categoryList.data);
      if (branchList.ok) setBranches(branchList.data);
    });
    return () => {
      live = false;
    };
  }, [organisation.id]);

  const save = async () => {
    setBusy(true);
    setLine({ tone: 'status', text: '' });
    const result = await updateGivingLook(organisation.id, choice);
    setBusy(false);
    if (result.ok) {
      onChange(result.data);
      setLine({ tone: 'status', text: COPY.saved });
    } else setLine({ tone: 'error', text: refusalOf(result).form });
  };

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
