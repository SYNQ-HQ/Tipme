import type {
  GivingIcon,
  PublicGivingCategory,
  PublicGivingPage,
  StudioAccentId,
  StudioStyleId,
} from '@tipme/contracts';
import {
  branchesInForce,
  CURRENT_FEE_POLICY,
  type GivingNotTakingReason,
  type GivingReadiness,
  type GivingRoute,
} from '@tipme/domain';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Database } from '../client.js';
import {
  givingBranches,
  givingCategories,
  givingOrganisations,
  givingSlugs,
} from '../schema.js';
import { guarded } from './errors.js';
import {
  givingReadinessFor,
  type RouteAccountCheck,
} from './giving-account-readiness.js';
import { givingSettingsInForce } from './giving-settings.js';

// TipMe Giving, Task 8 (spec §6.1, §6.3): what a giver's page needs, read for the web to cache. One
// query per table and nothing per gift (a Sunday rush is cached at the edge, not read gift by gift).
//
// `/give/<org>/<a>/<b>`: `a` is looked up in `giving_slugs` (a branch or a category share one
// namespace), and `a/b` must be a branch then a category. Anything that no longer resolves answers
// the organisation's page with `canonicalPath` naming what was kept, never null (printed codes
// never break): a closed branch, branches not in force, a hidden, archived or lapse-archived
// category, a category of another branch, a branch-only category without its branch. The slug rows
// are LEFT JOINed, so a slug whose branch or category is gone is a fallback, not an error (G-R33).
// Null is only for an unknown organisation (G-R14): a pending or suspended one has its page, with
// `takingGifts` false (as does any organisation on a copy that can't collect gifts).

type Resolved = {
  branch: { id: string; slug: string; name: string; city: string } | null;
  category: (PublicGivingCategory & { id: string }) | null;
  path: string[];
};

/** The giver-facing page for `/give/<orgSlug>/<path...>`. Only the first two path parts count. */
export function publicGivingPage(
  db: Database,
  orgSlug: string,
  path: string[],
  /** What this copy can collect (a chosen collection per route, the collect switch). */
  readiness: GivingReadiness & {
    accountCheck?: RouteAccountCheck;
    /** `own_checkout_gifts` is on, for a copy that can open TipMe's own payment page. */
    ownPage?: boolean;
  },
  now: Date = new Date(),
): Promise<PublicGivingPage | null> {
  return guarded(async () => {
    const resolved = await resolveGivingAddress(
      db,
      orgSlug,
      path,
      now,
      readiness,
    );
    return resolved?.page ?? null;
  });
}

/**
 * The page and the ids behind it, for starting a gift (Task 18): one resolver, so a gift lands where
 * the page the giver saw said it would (a branch not in force is no branch; a hidden, archived or
 * other branch's category is none).
 */
export interface ResolvedGivingAddress {
  page: PublicGivingPage;
  organisationId: string;
  plan: 'free' | 'pro';
  branchId: string | null;
  categoryId: string | null;
  /** The organisation's route now: a gift copies it when it starts. */
  route: GivingRoute;
  /** Why the organisation takes no gifts now, or null when it does. */
  notTakingReason: GivingNotTakingReason | null;
}

export async function resolveGivingAddress(
  db: Database,
  orgSlug: string,
  path: string[],
  now: Date,
  readiness: GivingReadiness & {
    accountCheck?: RouteAccountCheck;
    /** `own_checkout_gifts` is on, for a copy that can open TipMe's own payment page. */
    ownPage?: boolean;
  },
): Promise<ResolvedGivingAddress | null> {
  const slug = orgSlug.toLowerCase();
  const [org] = await db
    .select({
      id: givingOrganisations.id,
      slug: givingOrganisations.slug,
      name: givingOrganisations.name,
      status: givingOrganisations.status,
      plan: givingOrganisations.plan,
      route: givingOrganisations.givingRoute,
      branchesOn: givingOrganisations.branchesOn,
      logoPath: givingOrganisations.logoPath,
      coverPath: givingOrganisations.coverPath,
      askName: givingOrganisations.askName,
      asksPurpose: givingOrganisations.otherAsksPurpose,
      quickPicksMinor: givingOrganisations.quickPicksMinor,
      studioStyle: givingOrganisations.studioStyle,
      studioAccent: givingOrganisations.studioAccent,
    })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.slug, slug));
  if (!org) return null;
  const inForce = branchesInForce({
    plan: org.plan as 'free' | 'pro',
    branchesOn: org.branchesOn,
  });
  const wanted = path
    .slice(0, 2)
    .map((part) => part.toLowerCase())
    .filter((part) => part !== '');

  const [slugRows, categoryRows, branchRows, settings] = await Promise.all([
    wanted.length === 0
      ? Promise.resolve([])
      : db
          .select({
            slug: givingSlugs.slug,
            branchId: givingBranches.id,
            branchName: givingBranches.name,
            branchCity: givingBranches.city,
            branchClosedAt: givingBranches.closedAt,
            categoryId: givingCategories.id,
            categoryName: givingCategories.name,
            categoryIcon: givingCategories.icon,
            categoryBranchId: givingCategories.branchId,
            categoryHidden: givingCategories.hidden,
            categoryArchivedAt: givingCategories.archivedAt,
            categoryLapseArchivedAt: givingCategories.lapseArchivedAt,
          })
          .from(givingSlugs)
          .leftJoin(givingBranches, eq(givingBranches.id, givingSlugs.branchId))
          .leftJoin(
            givingCategories,
            eq(givingCategories.id, givingSlugs.categoryId),
          )
          .where(
            and(
              eq(givingSlugs.organisationId, org.id),
              inArray(givingSlugs.slug, wanted),
            ),
          ),
    db
      .select({
        slug: givingCategories.slug,
        name: givingCategories.name,
        icon: givingCategories.icon,
        branchId: givingCategories.branchId,
      })
      .from(givingCategories)
      .where(
        and(
          eq(givingCategories.organisationId, org.id),
          eq(givingCategories.hidden, false),
          isNull(givingCategories.archivedAt),
          isNull(givingCategories.lapseArchivedAt),
        ),
      )
      .orderBy(asc(givingCategories.position), asc(givingCategories.id)),
    inForce
      ? db
          .select({
            id: givingBranches.id,
            slug: givingBranches.slug,
            name: givingBranches.name,
            city: givingBranches.city,
          })
          .from(givingBranches)
          .where(
            and(
              eq(givingBranches.organisationId, org.id),
              isNull(givingBranches.closedAt),
            ),
          )
          .orderBy(asc(givingBranches.name), asc(givingBranches.id))
      : Promise.resolve([]),
    givingSettingsInForce(db, now),
  ]);

  const bySlug = new Map(slugRows.map((row) => [row.slug, row]));
  const categoryOf = (
    part: string,
    branchId: string | null,
  ): Resolved['category'] => {
    const row = bySlug.get(part);
    if (
      !row ||
      row.categoryId === null ||
      row.categoryHidden !== false ||
      row.categoryArchivedAt !== null ||
      row.categoryLapseArchivedAt !== null
    )
      return null;
    // Organisation-wide, or the branch's own: never another branch's, nor a branch's without it.
    if (row.categoryBranchId !== null && row.categoryBranchId !== branchId)
      return null;
    return {
      id: row.categoryId,
      slug: part,
      name: row.categoryName as string,
      icon: row.categoryIcon as GivingIcon,
    };
  };
  const branchOf = (part: string): Resolved['branch'] => {
    const row = bySlug.get(part);
    if (!row || row.branchId === null || row.branchClosedAt !== null)
      return null;
    // Branches not in force: nothing reads them, the link is the main page.
    if (!inForce) return null;
    return {
      id: row.branchId,
      slug: part,
      name: row.branchName as string,
      city: row.branchCity as string,
    };
  };

  const resolved = ((): Resolved => {
    const [a, b] = wanted;
    if (a === undefined) return { branch: null, category: null, path: [] };
    const branch = branchOf(a);
    // A branch that no longer resolves (closed, or not in force) still keeps an organisation-wide
    // category after it: the printed code lands on that category, not the picker.
    if (!branch && b !== undefined && bySlug.get(a)?.branchId != null) {
      const category = categoryOf(b, null);
      if (category) return { branch: null, category, path: [category.slug] };
    }
    if (branch) {
      const category = b === undefined ? null : categoryOf(b, branch.id);
      return {
        branch,
        category,
        path: category ? [a, category.slug] : [a],
      };
    }
    // Category first (any second part is dropped: a branch after a category isn't an address).
    const category = categoryOf(a, null);
    if (category) return { branch: null, category, path: [a] };
    return { branch: null, category: null, path: [] };
  })();

  const categories: PublicGivingCategory[] = categoryRows
    .filter(
      (row) =>
        row.branchId === null ||
        (resolved.branch !== null && row.branchId === resolved.branch.id),
    )
    .map((row) => ({
      slug: row.slug,
      name: row.name,
      icon: row.icon as GivingIcon,
    }));
  const verified = org.status === 'verified';
  const route = org.route as GivingRoute;
  const { accountCheck, ...rest } = readiness;
  const { takingGifts, reason } = await givingReadinessFor(db, {
    organisationId: org.id,
    verified,
    route,
    readiness: rest,
    accountCheck,
  });

  const page: PublicGivingPage = {
    organisation: {
      slug: org.slug,
      name: org.name,
      // The public image route serves only a verified organisation's images (G-R14).
      logoPath: verified ? org.logoPath : null,
      coverPath: verified ? org.coverPath : null,
      verified,
      // Verified, and this copy can take gifts on the organisation's route (its collection is chosen,
      // and for You collect the switch is on): where it can't, the page says so up front instead of
      // letting the giver type an amount and press Give.
      takingGifts,
      ...(readiness.ownPage && route === 'collect'
        ? { ownPage: true as const }
        : {}),
      // Free, or Pro lapsed, reads as Classic (spec §7.1, G-R11): the stored look waits for a renewal.
      look:
        org.plan === 'pro'
          ? {
              style: org.studioStyle as StudioStyleId,
              accent: org.studioAccent as StudioAccentId | null,
            }
          : { style: 'classic', accent: null },
    },
    branch: resolved.branch && {
      slug: resolved.branch.slug,
      name: resolved.branch.name,
      city: resolved.branch.city,
    },
    branches:
      inForce && resolved.branch === null && branchRows.length > 0
        ? branchRows.map(({ slug: s, name, city }) => ({
            slug: s,
            name,
            city,
          }))
        : null,
    category: resolved.category && {
      slug: resolved.category.slug,
      name: resolved.category.name,
      icon: resolved.category.icon,
    },
    categories,
    askName: org.askName,
    asksPurpose: org.asksPurpose,
    quickPicksMinor: org.quickPicksMinor.map((pick) => pick.toString()),
    minMinor: CURRENT_FEE_POLICY.minTipMinor.toString(),
    maxMinor: settings.maxGiftMinor?.toString() ?? null,
    canonicalPath: ['/give', org.slug, ...resolved.path].join('/'),
  };
  return {
    page,
    organisationId: org.id,
    plan: org.plan as 'free' | 'pro',
    branchId: resolved.branch?.id ?? null,
    categoryId: resolved.category?.id ?? null,
    route,
    notTakingReason: reason,
  };
}

/** An organisation's slug, for refreshing its cached public pages after a write; null if unknown. */
export function givingSlugOf(
  db: Database,
  organisationId: string,
): Promise<string | null> {
  return guarded(async () => {
    const [row] = await db
      .select({ slug: givingOrganisations.slug })
      .from(givingOrganisations)
      .where(eq(givingOrganisations.id, organisationId));
    return row?.slug ?? null;
  });
}
