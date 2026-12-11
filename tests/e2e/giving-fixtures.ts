import { createHmac, randomUUID } from 'node:crypto';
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
  route = 'direct',
  merchantAccount = status === 'verified',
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
  route?: 'direct' | 'collect';
  /** A ready `mock` merchant account; on for a verified organisation. */
  merchantAccount?: boolean;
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
       other_asks_purpose, quick_picks_minor, studio_style, studio_accent, created_by, giving_route)
     VALUES ($1, $2, $3, 'church', 'Church Office', 'office@example.com', $4,
       CASE WHEN $4 <> 'pending' THEN now() END, CASE WHEN $4 <> 'pending' THEN $5::uuid END,
       CASE WHEN $4 = 'suspended' THEN now() END,
       CASE WHEN $4 = 'suspended' THEN 'Test suspension' END,
       $6, $7, $8, $9, $10::bigint[], $11, $12, $5, $13)`,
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
      route,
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
  // A verified organisation can take gifts: a ready merchant account, so slice 2's real
  // `directAccountReady` keeps the phase 1 and slice 1 specs passing.
  if (merchantAccount) await seedOrganisationAccount(organisationId);
  return {
    organisationId,
    slug,
    ownerId,
    branches: branchIds,
    categories: categoryIds,
  };
}

/**
 * One of an organisation's partner accounts, written straight into `payment_accounts`. A merchant
 * account (the default) can take charges; a receive-only one cannot. `manualPayouts` sets
 * `manual_payouts_at`. Returns the account's id.
 */
export async function seedOrganisationAccount(
  organisationId: string,
  {
    receiveOnly = false,
    status = 'ACTIVE',
    provider = 'mock',
    environment = 'sandbox',
    reference = `acct_${randomUUID().slice(0, 8)}`,
    chargesEnabled = !receiveOnly,
    manualPayouts = true,
  }: {
    receiveOnly?: boolean;
    status?: string;
    provider?: string;
    environment?: 'sandbox' | 'live';
    reference?: string;
    chargesEnabled?: boolean;
    manualPayouts?: boolean;
  } = {},
): Promise<string> {
  const id = randomUUID();
  await sql(
    `INSERT INTO payment_accounts (id, organisation_id, provider, environment,
       provider_account_reference, status, receive_only, charges_enabled, payouts_enabled,
       fee_collector, manual_payouts_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'platform', CASE WHEN $10 THEN now() END)`,
    [
      id,
      organisationId,
      provider,
      environment,
      reference,
      status,
      receiveOnly,
      chargesEnabled,
      status === 'ACTIVE',
      manualPayouts,
    ],
  );
  return id;
}

/**
 * An organisation's current bank, written straight into `payout_destinations` (the owner's PUT
 * would need a code and the partner's name check). `nameCheck` is 'matched' by default, so a taking
 * organisation reads ready on You collect; pass 'review', 'approved' or null for the others.
 * `previous: true` also writes an older, replaced bank, so the current one reads as held for its
 * first 24 hours. Returns the current row's destination reference.
 */
export async function seedOrganisationBank(
  organisationId: string,
  {
    provider = 'mock',
    nameCheck = 'matched',
    status = 'usable',
    bankCode = '058',
    bankName = 'Guaranty Trust Bank',
    last4 = '6789',
    paymentAccountId = null,
    previous = false,
    createdAt = new Date(),
  }: {
    provider?: string;
    nameCheck?: 'matched' | 'review' | 'approved' | null;
    status?: 'usable' | 'pending_review' | 'rejected';
    bankCode?: string;
    bankName?: string;
    last4?: string;
    paymentAccountId?: string | null;
    previous?: boolean;
    createdAt?: Date;
  } = {},
): Promise<string> {
  const insert = (
    id: string,
    ref: string,
    check: string | null,
    saved: Date,
    replacedAt: Date | null,
  ) =>
    sql(
      `INSERT INTO payout_destinations (id, organisation_id, payment_account_id, provider,
         destination_reference, bank_code, bank_name, account_last4, status, name_check, created_at,
         replaced_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        id,
        organisationId,
        paymentAccountId,
        provider,
        ref,
        bankCode,
        bankName,
        last4,
        status,
        check,
        saved,
        replacedAt,
      ],
    );
  if (previous)
    await insert(
      randomUUID(),
      `dest_${randomUUID().slice(0, 8)}`,
      'matched',
      new Date(new Date(createdAt).getTime() - 86_400_000),
      new Date(createdAt),
    );
  const destinationRef = `dest_${randomUUID().slice(0, 8)}`;
  await insert(randomUUID(), destinationRef, nameCheck, createdAt, null);
  return destinationRef;
}

/** The e2e API's STATUS_TOKEN_SECRET (playwright.config.ts). */
const E2E_STATUS_TOKEN_SECRET = 'e2e-only-status-token-secret-32-characters';

/** A gift's receipt token, as the API makes it: the status HMAC over `gift:<id>` (Task 12). */
export const giftTokenFor = (giftId: string) =>
  createHmac('sha256', E2E_STATUS_TOKEN_SECRET)
    .update(`gift:${giftId}`)
    .digest('base64url');

/**
 * A gift row, seeded straight into the table (gifts aren't started by the app until Task 18). The
 * giver's name, note and email are filled with made-up words so a spec can prove none reaches the
 * receipt. Returns the receipt's address with its token in the fragment, as the giver's link has it.
 */
export async function seedGift({
  organisationId,
  categoryId,
  branchId = null,
  status = 'pending',
  amountMinor = 1_000_000,
  giverName = 'Example Giver',
  method = null,
  source = 'link',
  createdAt = new Date(),
  route = 'direct',
}: {
  organisationId: string;
  categoryId: string;
  branchId?: string | null;
  status?: 'pending' | 'successful' | 'failed' | 'refunded';
  amountMinor?: number;
  /** Task 11: null is a guest gift. */
  giverName?: string | null;
  method?: 'card' | 'bank_transfer' | null;
  source?: 'qr' | 'link';
  createdAt?: Date;
  /** A collect gift carries its price snapshot (3%, the Pro rate), as the database requires. */
  route?: 'direct' | 'collect';
}): Promise<{ giftId: string; reference: string; link: string }> {
  const giftId = randomUUID();
  const reference = `GIFT-${giftId.slice(0, 6).toUpperCase()}`;
  await sql(
    `INSERT INTO giving_gifts (id, organisation_id, branch_id, category_id, reference, amount_minor,
       currency, status, failure, verified_at, source, giver_name, note, receipt_email_sealed,
       receipt_email_hint, provider, idempotency_key, method, created_at, route, fee_bps, fee_minor,
       organisation_minor)
     VALUES ($1, $2, $3, $4, $5, $6, 'NGN', $7, CASE WHEN $7 = 'failed' THEN 'declined' END,
       CASE WHEN $7 IN ('successful', 'refunded') THEN $12::timestamptz + interval '1 minute' END,
       $9, $10, 'Example private note', 'example-sealed-value', 'e***@example.com', 'mock', $8,
       $11, $12, $13, CASE WHEN $13 = 'collect' THEN 300 END,
       CASE WHEN $13 = 'collect' THEN ($6::bigint * 300 + 5000) / 10000 END,
       CASE WHEN $13 = 'collect' THEN $6::bigint - ($6::bigint * 300 + 5000) / 10000 END)`,
    [
      giftId,
      organisationId,
      branchId,
      categoryId,
      reference,
      amountMinor,
      status,
      randomUUID(),
      source,
      giverName,
      method,
      createdAt,
      route,
    ],
  );
  return {
    giftId,
    reference,
    link: `/gift/${giftId}#t=${giftTokenFor(giftId)}`,
  };
}

/**
 * Many successful guest gifts at once (Task 11's paging), a minute apart, newest now. Made-up
 * references, no giver details.
 */
export async function seedGifts({
  organisationId,
  categoryId,
  count,
  amountMinor = 500_000,
}: {
  organisationId: string;
  categoryId: string;
  count: number;
  amountMinor?: number;
}): Promise<void> {
  await sql(
    `INSERT INTO giving_gifts (id, organisation_id, category_id, reference, amount_minor, currency,
       status, verified_at, source, provider, idempotency_key, created_at)
     SELECT gen_random_uuid(), $1, $2, 'GIFT-' || upper(substr(md5(random()::text), 1, 8)), $3,
       'NGN', 'successful', now() - (n || ' minutes')::interval, 'link', 'mock',
       gen_random_uuid()::text, now() - (n || ' minutes')::interval
       FROM generate_series(1, $4::int) AS n`,
    [organisationId, categoryId, amountMinor, count],
  );
}

/**
 * Task 18: the gifts an organisation's givers started through the app (not seeded), newest first,
 * for a spec to find its own gift and the reference its receipt shows.
 */
export async function giftsOf(organisationId: string): Promise<
  {
    giftId: string;
    reference: string;
    status: string;
    source: string;
    method: string | null;
    route: string;
  }[]
> {
  return sql<{
    giftId: string;
    reference: string;
    status: string;
    source: string;
    method: string | null;
    route: string;
  }>(
    `SELECT id AS "giftId", reference, status, source, method, route
       FROM giving_gifts WHERE organisation_id = $1 ORDER BY created_at DESC`,
    [organisationId],
  );
}
