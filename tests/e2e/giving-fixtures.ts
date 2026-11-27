import { randomUUID } from 'node:crypto';
import { sql } from './ops-helpers';

// TipMe Giving: e2e fixtures (ruling G-R25), following business-fixtures.ts. They write rows
// directly, so a spec never depends on another task's screens. Tasks 10, 11, 16 and 18 add a gift
// and staff here. No personal data: the repo is public, so names and emails are made up.

/** The six categories every organisation starts with (packages/domain GIVING_DEFAULT_CATEGORIES). */
export const DEFAULT_CATEGORIES = [
  { slug: 'tithe', name: 'Tithe', icon: 'coins' },
  { slug: 'offering', name: 'Offering', icon: 'gift' },
  { slug: 'thanksgiving', name: 'Thanksgiving', icon: 'sparkles' },
  { slug: 'building-project', name: 'Building Project', icon: 'building' },
  { slug: 'welfare', name: 'Welfare', icon: 'heart' },
  { slug: 'other', name: 'Other', icon: 'dots' },
] as const;

export type SeedCategory = {
  slug: string;
  name: string;
  icon: string;
  /** A branch-only category: the slug of one of `branches`. */
  branch?: string;
  hidden?: boolean;
};

/** An account that only owns things: no page, no sign-in (`created_by` needs a user). */
export async function seedOwner(): Promise<string> {
  const id = randomUUID();
  await sql(`INSERT INTO users (id) VALUES ($1)`, [id]);
  return id;
}

/**
 * An organisation with its owner, branches and categories, and the slug rows that give each its
 * address (one namespace, spec §6.1). `slug` defaults to a fresh one, so specs never share pages.
 */
export async function seedOrganisation({
  owner,
  status = 'verified',
  plan = 'free',
  slug = `grace-${randomUUID().slice(0, 8)}`,
  name = 'Grace Assembly',
  branchesOn = false,
  branches = [],
  categories = DEFAULT_CATEGORIES,
  askName = false,
  asksPurpose = false,
  quickPicksMinor = ['200000', '500000', '1000000'],
  studioStyle = 'classic',
  studioAccent = null,
}: {
  owner?: string;
  status?: 'pending' | 'verified' | 'suspended';
  plan?: 'free' | 'pro';
  slug?: string;
  name?: string;
  branchesOn?: boolean;
  branches?: { slug: string; name: string; city?: string; closed?: boolean }[];
  categories?: readonly SeedCategory[];
  askName?: boolean;
  asksPurpose?: boolean;
  quickPicksMinor?: [string, string, string];
  studioStyle?: string;
  studioAccent?: string | null;
} = {}): Promise<{
  organisationId: string;
  slug: string;
  ownerId: string;
  branches: Record<string, string>;
  categories: Record<string, string>;
}> {
  const ownerId = owner ?? (await seedOwner());
  const organisationId = randomUUID();
  await sql(
    `INSERT INTO giving_organisations (id, slug, name, type, contact_name, contact_email, status,
       verified_at, verified_by, suspended_at, suspended_reason, plan, branches_on, ask_name,
       other_asks_purpose, quick_picks_minor, studio_style, studio_accent, created_by)
     VALUES ($1, $2, $3, 'church', 'Church Office', 'office@example.com', $4,
       CASE WHEN $4 <> 'pending' THEN now() END, CASE WHEN $4 <> 'pending' THEN $5::uuid END,
       CASE WHEN $4 = 'suspended' THEN now() END,
       CASE WHEN $4 = 'suspended' THEN 'Test suspension' END,
       $6, $7, $8, $9, $10::bigint[], $11, $12, $5)`,
    [
      organisationId,
      slug,
      name,
      status,
      ownerId,
      plan,
      branchesOn,
      askName,
      asksPurpose,
      quickPicksMinor,
      studioStyle,
      studioAccent,
    ],
  );
  await sql(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES ($1, $2, $3, 'owner')`,
    [randomUUID(), organisationId, ownerId],
  );
  const branchIds: Record<string, string> = {};
  for (const branch of branches) {
    const id = randomUUID();
    await sql(
      `INSERT INTO giving_branches (id, organisation_id, slug, name, city, closed_at)
       VALUES ($1, $2, $3, $4, $5, CASE WHEN $6 THEN now() END)`,
      [
        id,
        organisationId,
        branch.slug,
        branch.name,
        branch.city ?? 'Lagos',
        Boolean(branch.closed),
      ],
    );
    await sql(
      `INSERT INTO giving_slugs (organisation_id, slug, branch_id) VALUES ($1, $2, $3)`,
      [organisationId, branch.slug, id],
    );
    branchIds[branch.slug] = id;
  }
  const categoryIds: Record<string, string> = {};
  for (const [position, category] of categories.entries()) {
    const id = randomUUID();
    const branchId = category.branch ? branchIds[category.branch] : null;
    if (category.branch && !branchId)
      throw new Error(`no branch ${category.branch} for ${category.slug}`);
    await sql(
      `INSERT INTO giving_categories (id, organisation_id, branch_id, slug, name, icon, position, hidden)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        organisationId,
        branchId,
        category.slug,
        category.name,
        category.icon,
        position,
        Boolean(category.hidden),
      ],
    );
    await sql(
      `INSERT INTO giving_slugs (organisation_id, slug, category_id) VALUES ($1, $2, $3)`,
      [organisationId, category.slug, id],
    );
    categoryIds[category.slug] = id;
  }
  return {
    organisationId,
    slug,
    ownerId,
    branches: branchIds,
    categories: categoryIds,
  };
}
