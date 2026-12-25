import { randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { sql } from './ops-helpers';
import { API_ORIGIN } from './stack';

// TipMe for businesses: e2e fixtures every lane seeds with (plan B0 Task 3). They write rows
// directly, never through another lane's routes, so the wave-1 PRs never depend on each other.

/** The account and page behind a signed-up test person's email. */
export async function accountOf(
  email: string,
): Promise<{ userId: string; profileId: string }> {
  const [row] = await sql<{ user_id: string; profile_id: string }>(
    `SELECT u.id AS user_id, p.id AS profile_id
       FROM users u JOIN profiles p ON p.user_id = u.id
      WHERE lower(u.email) = lower($1)`,
    [email],
  );
  if (!row) throw new Error(`no account for ${email}`);
  return { userId: row.user_id, profileId: row.profile_id };
}

/** A business with its locations and its owner; `slug` defaults to a fresh one. */
export async function seedBusiness({
  owner,
  status = 'verified',
  slug = `biz-${randomUUID().slice(0, 8)}`,
  name = 'The Yellow Chilli',
  locations = [{ slug: 'vi', name: 'Victoria Island' }],
}: {
  owner: string;
  status?: 'pending' | 'verified' | 'suspended';
  slug?: string;
  name?: string;
  locations?: { slug: string; name?: string; closed?: boolean }[];
}): Promise<{
  businessId: string;
  slug: string;
  locations: { id: string; slug: string }[];
}> {
  const businessId = randomUUID();
  const decided = status !== 'pending';
  await sql(
    `INSERT INTO businesses (id, slug, name, status, contact_name, contact_email, created_by,
       verified_at, verified_by, suspended_at, suspended_reason)
     VALUES ($1, $2, $3, $4, 'Funke', 'funke@example.com', $5,
       CASE WHEN $6 THEN now() END, CASE WHEN $6 THEN $5::uuid END,
       CASE WHEN $4 = 'suspended' THEN now() END,
       CASE WHEN $4 = 'suspended' THEN 'Test suspension' END)`,
    [businessId, slug, name, status, owner, decided],
  );
  const seeded = [];
  for (const location of locations) {
    const id = randomUUID();
    await sql(
      `INSERT INTO business_locations (id, business_id, slug, name, address, closed_at)
       VALUES ($1, $2, $3, $4, '27 Ademola Adetokunbo, Lagos', CASE WHEN $5 THEN now() END)`,
      [
        id,
        businessId,
        location.slug,
        location.name ?? location.slug.toUpperCase(),
        Boolean(location.closed),
      ],
    );
    seeded.push({ id, slug: location.slug });
  }
  await sql(
    `INSERT INTO business_managers (id, business_id, user_id, role) VALUES ($1, $2, $3, 'owner')`,
    [randomUUID(), businessId, owner],
  );
  return { businessId, slug, locations: seeded };
}

/** A staff member: a TipMe page at a location, optionally on shift now. */
export async function seedMember({
  locationId,
  profileId,
  shownName = 'Tobi',
  onShift = false,
}: {
  locationId: string;
  profileId: string;
  shownName?: string;
  onShift?: boolean;
}): Promise<{ memberId: string }> {
  const memberId = randomUUID();
  await sql(
    `INSERT INTO business_members (id, location_id, profile_id, shown_name, joined_at) VALUES ($1, $2, $3, $4, now())`,
    [memberId, locationId, profileId, shownName],
  );
  if (onShift)
    await sql(
      `INSERT INTO business_shifts (id, member_id, started_at, started_by) VALUES ($1, $2, now(), 'self')`,
      [randomUUID(), memberId],
    );
  return { memberId };
}

/**
 * A paid pretend tip made at a business through the API: quote and intent with the member, mock
 * pay. Throws with the API's answer when the quote or the intent is refused.
 */
export async function payAtBusiness(
  request: APIRequestContext,
  {
    handle,
    memberId,
    amountMinor = '200000',
  }: { handle: string; memberId?: string; amountMinor?: string },
): Promise<{ tipId: string; statusToken: string }> {
  const quoteResponse = await request.post(`${API_ORIGIN}/v1/tip-quotes`, {
    // As the business tip page quotes: with the member, so a share in force is in the quote
    // (an intent against a quote without it is stale, QUOTE_EXPIRED, R2-C2).
    data: {
      handle,
      amountMinor,
      currency: 'NGN',
      ...(memberId ? { businessMemberId: memberId } : {}),
    },
  });
  const quote = await quoteResponse.json();
  if (!quote?.data)
    throw new Error(
      `payAtBusiness: the quote answered ${quoteResponse.status()} ${JSON.stringify(quote)}`,
    );
  const intentResponse = await request.post(`${API_ORIGIN}/v1/tip-intents`, {
    headers: { 'idempotency-key': randomUUID() },
    data: {
      quoteId: quote.data.quoteId,
      ...(memberId ? { businessMemberId: memberId } : {}),
    },
  });
  const intent = await intentResponse.json();
  if (!intent?.data)
    throw new Error(
      `payAtBusiness: the tip intent answered ${intentResponse.status()} ${JSON.stringify(intent)}`,
    );
  const reference = String(intent.data.checkoutUrl).split('/mock-checkout/')[1];
  await request.post(`${API_ORIGIN}/v1/mock-provider/checkout/${reference}`, {
    data: { outcome: 'succeed' },
  });
  return { tipId: intent.data.tipId, statusToken: intent.data.statusToken };
}

/**
 * Business release 2: a share agreement for a member, by default accepted and in force since
 * yesterday (proposed 15 days ago, so the database's 14-day notice holds).
 */
export async function seedAgreement({
  memberId,
  proposedByUser,
  businessBps = 1000,
  accepted = true,
  startedDaysAgo = 1,
}: {
  memberId: string;
  proposedByUser: string;
  businessBps?: 0 | 1000 | 2000 | 3000 | 5000;
  accepted?: boolean;
  startedDaysAgo?: number;
}): Promise<{ agreementId: string }> {
  const agreementId = randomUUID();
  // The database refuses a backdated proposal; seeded history uses the test-only setting, set
  // for this one statement's transaction before the row is written.
  await sql(
    `WITH hatch AS (SELECT set_config('tipme.allow_backdate', 'on', true))
     INSERT INTO share_agreements (id, member_id, business_bps, proposed_by, proposed_by_user,
       proposed_at, effective_from, accepted_at)
     SELECT $1::uuid, $2::uuid, $3::int, 'business', $4::uuid,
       now() - make_interval(days => $5::int + 14), now() - make_interval(days => $5::int),
       CASE WHEN $6::boolean THEN now() - make_interval(days => $5::int + 13) END
       FROM hatch`,
    [
      agreementId,
      memberId,
      businessBps,
      proposedByUser,
      startedDaysAgo,
      accepted,
    ],
  );
  return { agreementId };
}

/** Business release 2: a table card at a location (M18), with a fresh 10-character code. */
export async function seedTableCard({
  locationId,
  createdBy,
  label = 'Table 1',
}: {
  locationId: string;
  createdBy: string;
  label?: string;
}): Promise<{ cardId: string; code: string }> {
  const cardId = randomUUID();
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  const code = Array.from(
    { length: 10 },
    () => alphabet[Math.floor(Math.random() * 32)],
  ).join('');
  await sql(
    `INSERT INTO table_cards (id, location_id, label, code, created_by) VALUES ($1, $2, $3, $4, $5)`,
    [cardId, locationId, label, code, createdBy],
  );
  return { cardId, code };
}

/**
 * A business logo, stored as the upload route stores one (a `business_logos` row with its bytes, a
 * new version and its public address). `webp` is a test image the caller makes.
 */
export async function seedBusinessLogo(
  businessId: string,
  webp: Buffer,
): Promise<string> {
  const [row] = await sql<{ version: number }>(
    `UPDATE businesses SET logo_version = logo_version + 1 WHERE id = $1 RETURNING logo_version AS version`,
    [businessId],
  );
  if (!row) throw new Error(`no business ${businessId}`);
  const path = `/v1/business-logos/${businessId}/${row.version}.webp`;
  await sql(
    `INSERT INTO business_logos (business_id, version, bytes) VALUES ($1, $2, $3)
     ON CONFLICT (business_id) DO UPDATE SET version = EXCLUDED.version, bytes = EXCLUDED.bytes`,
    [businessId, row.version, webp],
  );
  await sql(`UPDATE businesses SET logo_path = $2 WHERE id = $1`, [
    businessId,
    path,
  ]);
  return path;
}

/** An owner's invitation as migration 0187 leaves one that was open: cancelled, and marked. */
export async function seedCancelledOwnerInvite(
  businessId: string,
  email: string,
) {
  await sql(
    `INSERT INTO business_invitations (id, business_id, kind, manager_role, target, email_lower,
       code_sha256, invited_by, expires_at, revoked_at, revoked_for_code)
     SELECT gen_random_uuid(), id, 'manager', 'owner', 'email', $2, gen_random_uuid()::text,
            created_by, now() + interval '5 days', now(), true
       FROM businesses WHERE id = $1`,
    [businessId, email],
  );
}
