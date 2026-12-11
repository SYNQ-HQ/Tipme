import { randomUUID } from 'node:crypto';

// TipMe Giving: integration fixtures (Task 11). They write rows straight into the tables, so a test
// never depends on another task's operations. No personal data: the repo is public, so every name
// and email here is made up.

/** The six categories every organisation starts with (packages/domain GIVING_DEFAULT_CATEGORIES). */
export const DEFAULT_CATEGORIES = [
  { slug: 'tithe', name: 'Tithe', icon: 'coins' },
  { slug: 'offering', name: 'Offering', icon: 'gift' },
  { slug: 'thanksgiving', name: 'Thanksgiving', icon: 'sparkles' },
  { slug: 'building-project', name: 'Building Project', icon: 'building' },
  { slug: 'welfare', name: 'Welfare', icon: 'heart' },
  { slug: 'other', name: 'Other', icon: 'dots' },
];

/** An account with no page and no sign-in. */
export async function seedUser(pool) {
  const id = randomUUID();
  await pool.query(`INSERT INTO users (id) VALUES ($1)`, [id]);
  return id;
}

/**
 * An organisation with its owner, branches and the default categories, and the slug rows that give
 * each its address. Returns ids by slug.
 */
export async function seedOrganisation(
  pool,
  {
    ownerId,
    status = 'verified',
    plan = 'free',
    branchesOn = false,
    branches = [],
    name = 'Grace Assembly',
    slug = `grace-${randomUUID().slice(0, 8)}`,
    route = 'direct',
    merchantAccount = status === 'verified',
  } = {},
) {
  const owner = ownerId ?? (await seedUser(pool));
  const organisationId = randomUUID();
  await pool.query(
    `INSERT INTO giving_organisations (id, slug, name, type, contact_name, contact_email, status,
       verified_at, plan, branches_on, quick_picks_minor, created_by, giving_route)
     VALUES ($1, $2, $3, 'church', 'Church Office', 'office@example.com', $4,
       CASE WHEN $4 <> 'pending' THEN now() END, $5, $6, '{200000,500000,1000000}', $7, $8)`,
    [organisationId, slug, name, status, plan, branchesOn, owner, route],
  );
  await pool.query(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES ($1, $2, $3, 'owner')`,
    [randomUUID(), organisationId, owner],
  );
  const branchIds = {};
  for (const branch of branches) {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO giving_branches (id, organisation_id, slug, name, city) VALUES ($1, $2, $3, $4, 'Lagos')`,
      [id, organisationId, branch.slug, branch.name],
    );
    await pool.query(
      `INSERT INTO giving_slugs (organisation_id, slug, branch_id) VALUES ($1, $2, $3)`,
      [organisationId, branch.slug, id],
    );
    branchIds[branch.slug] = id;
  }
  const categoryIds = {};
  for (const [position, category] of DEFAULT_CATEGORIES.entries()) {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO giving_categories (id, organisation_id, slug, name, icon, position)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        organisationId,
        category.slug,
        category.name,
        category.icon,
        position,
      ],
    );
    await pool.query(
      `INSERT INTO giving_slugs (organisation_id, slug, category_id) VALUES ($1, $2, $3)`,
      [organisationId, category.slug, id],
    );
    categoryIds[category.slug] = id;
  }
  // A verified organisation can take gifts: a ready merchant account, so slice 2's real
  // `directAccountReady` keeps the phase 1 and slice 1 suites passing.
  if (merchantAccount) await seedOrganisationAccount(pool, organisationId);
  return {
    organisationId,
    ownerId: owner,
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
  pool,
  organisationId,
  {
    receiveOnly = false,
    status = 'ACTIVE',
    provider = 'mock',
    environment = 'sandbox',
    reference = `acct_${randomUUID().slice(0, 8)}`,
    chargesEnabled = !receiveOnly,
    manualPayouts = true,
  } = {},
) {
  const id = randomUUID();
  await pool.query(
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
  pool,
  organisationId,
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
  } = {},
) {
  const insert = (id, ref, check, saved, replacedAt) =>
    pool.query(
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

/** Another admin on the organisation, with a fresh account. Returns the user's id. */
export async function seedAdmin(pool, organisationId, role, branchId = null) {
  const userId = await seedUser(pool);
  await pool.query(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id) VALUES ($1, $2, $3, $4, $5)`,
    [randomUUID(), organisationId, userId, role, branchId],
  );
  return userId;
}

/**
 * A gift row, inserted directly (gifts aren't started by the app until Task 18). Successful and
 * refunded gifts get a verified time. Returns the gift's id and reference.
 */
export async function seedGift(
  pool,
  {
    organisationId,
    categoryId,
    branchId = null,
    status = 'successful',
    amountMinor = 500_000n,
    createdAt = new Date(),
    method = 'card',
    source = 'link',
    giverName = null,
    note = null,
    purposeNote = null,
    receiptEmailSealed = null,
    receiptEmailHint = null,
    shareContact = false,
  },
) {
  const id = randomUUID();
  const reference = `TMG-${id.slice(0, 4).toUpperCase()}-${id.slice(4, 8).toUpperCase()}`;
  const verified =
    status === 'successful' || status === 'refunded'
      ? new Date(new Date(createdAt).getTime() + 60_000)
      : null;
  await pool.query(
    `INSERT INTO giving_gifts (id, organisation_id, branch_id, category_id, reference, amount_minor,
       currency, status, failure, method, source, giver_name, note, purpose_note,
       receipt_email_sealed, receipt_email_hint, share_contact, provider, idempotency_key,
       created_at, verified_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'NGN', $7, CASE WHEN $7 = 'failed' THEN 'declined' END, $8, $9,
       $10, $11, $12, $13, $14, $15, 'mock', $16, $17, $18)`,
    [
      id,
      organisationId,
      branchId,
      categoryId,
      reference,
      String(amountMinor),
      status,
      method,
      source,
      giverName,
      note,
      purposeNote,
      receiptEmailSealed,
      receiptEmailHint,
      shareContact,
      randomUUID(),
      createdAt,
      verified,
    ],
  );
  return { giftId: id, reference };
}
