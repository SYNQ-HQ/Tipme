// Referral links (Task 4) test fixtures: accounts, pages, businesses, tips with refunds and
// disputes, and referral rows, written straight into the tables (triggers bypassed) so a test can
// place any state at any time.
import { randomUUID } from 'node:crypto';

export const NOW = new Date('2026-12-08T10:00:00Z');
export const DAY = 86_400_000;
export const daysAfter = (from, n) => new Date(from.getTime() + n * DAY);
/** When a fixture's business owners and managers joined, unless a test says: before any test date. */
export const JOINED = new Date('2026-01-01T00:00:00Z');

export function referralWorld(database) {
  const { pool } = database;
  const query = (text, params) => pool.query(text, params);
  const rows = (text, params) => query(text, params).then((r) => r.rows);

  /** Runs `write` with triggers bypassed, as other tests place states. */
  async function raw(write) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      await write((text, params) => client.query(text, params));
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  const world = {
    query,
    rows,
    raw,
    async user({
      email = `u${randomUUID()}@example.com`,
      verified = true,
    } = {}) {
      const id = randomUUID();
      await query(
        `INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, $3)`,
        [id, email, verified ? NOW : null],
      );
      return id;
    },
    async profile(userId, { handle, publishedAt = null } = {}) {
      const id = randomUUID();
      const name =
        handle ?? `h${randomUUID().replaceAll('-', '').slice(0, 12)}`;
      await query(
        `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, page_state, first_published_at)
         VALUES ($1, $2, $3, lower($3), 'Page', 'live', $4)`,
        [id, userId, name, publishedAt],
      );
      return id;
    },
    /**
     * A business owned by `owner` with one location. Status `pending` has no verified_at.
     * `joinedAt` is when the owner's `business_managers` row was made.
     */
    async business(
      owner,
      {
        status = 'verified',
        verifiedAt = NOW,
        name = 'The Yellow Chilli',
        joinedAt = JOINED,
      } = {},
    ) {
      const businessId = randomUUID();
      const slug = `biz-${randomUUID().slice(0, 8)}`;
      await query(
        `INSERT INTO businesses (id, slug, name, status, contact_name, contact_email, created_by,
           verified_at, verified_by, suspended_at, suspended_reason)
         VALUES ($1, $2, $3, $4, 'Funke', 'funke@example.com', $5, $6, $7, $8, $9)`,
        [
          businessId,
          slug,
          name,
          status,
          owner,
          status === 'pending' ? null : verifiedAt,
          status === 'pending' ? null : owner,
          status === 'suspended' ? NOW : null,
          status === 'suspended' ? 'Test suspension' : null,
        ],
      );
      const locationId = randomUUID();
      await query(
        `INSERT INTO business_locations (id, business_id, slug, name, address)
         VALUES ($1, $2, 'vi', 'VI', '27 Ademola Adetokunbo, Lagos')`,
        [locationId, businessId],
      );
      await query(
        `INSERT INTO business_managers (id, business_id, user_id, role, created_at)
         VALUES ($1, $2, $3, 'owner', $4)`,
        [randomUUID(), businessId, owner, joinedAt],
      );
      return { businessId, locationId };
    },
    async manage(
      businessId,
      userId,
      {
        role = 'owner',
        removed = false,
        locationId = null,
        joinedAt = JOINED,
      } = {},
    ) {
      await query(
        `INSERT INTO business_managers (id, business_id, user_id, role, location_id, removed_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          randomUUID(),
          businessId,
          userId,
          role,
          locationId,
          removed ? NOW : null,
          joinedAt,
        ],
      );
    },
    /**
     * A completed tip. `to` is `{ profileId }` for a page, `{ teamLocationId }` for a team tip;
     * `locationId` also names a business location the tip was made at (with a member, as the
     * tips_business_pair check wants one).
     */
    async tip(
      to,
      completedAt,
      {
        gross = 100000,
        status = 'SUCCEEDED',
        locationId = null,
        currency = 'NGN',
      } = {},
    ) {
      const quoteId = randomUUID();
      const intentId = randomUUID();
      const tipId = randomUUID();
      const profileId = to.profileId ?? null;
      const teamLocationId = to.teamLocationId ?? null;
      await raw(async (q) => {
        await q(
          `INSERT INTO tip_quotes (id, profile_id, team_location_id, currency, tip_minor, platform_fee_minor,
             provider_fee_minor, payer_total_minor, recipient_net_minor, fee_policy_version, expires_at)
           VALUES ($1, $2, $3, $6, $4, 0, 0, $4, $4, 'test', $5)`,
          [quoteId, profileId, teamLocationId, gross, completedAt, currency],
        );
        await q(
          `INSERT INTO payment_intents (id, quote_id, profile_id, team_location_id, idempotency_key,
             request_fingerprint, status, expires_at)
           VALUES ($1, $2, $3, $4, $5, 'fp', 'SUCCEEDED', $6)`,
          [
            intentId,
            quoteId,
            profileId,
            teamLocationId,
            randomUUID(),
            completedAt,
          ],
        );
        await q(
          `INSERT INTO tips (id, intent_id, profile_id, team_location_id, currency, gross_minor, status,
             completed_at, created_at, business_location_id, business_member_id)
           VALUES ($1, $2, $3, $4, $10, $5, $6, $7, $7, $8, $9)`,
          [
            tipId,
            intentId,
            profileId,
            teamLocationId,
            gross,
            status,
            completedAt,
            locationId,
            locationId ? randomUUID() : null,
            currency,
          ],
        );
      });
      return tipId;
    },
    async refund(tipId, { status = 'PAID', createdAt = NOW, by } = {}) {
      await raw((q) =>
        q(
          `INSERT INTO tip_refunds (id, tip_id, status, amount_minor, currency, provider,
             provider_reference, requested_by, reason, created_at)
           VALUES ($1, $2, $3, 1000, 'NGN', 'mock', $4, $5, 'Test refund', $6)`,
          [randomUUID(), tipId, status, `ref_${randomUUID()}`, by, createdAt],
        ),
      );
    },
    async dispute(tipId, { status = 'open', createdAt = NOW } = {}) {
      await raw((q) =>
        q(
          `INSERT INTO disputes (id, provider, partner_dispute_id, tip_id, amount_minor, currency, status, created_at, last_event_at)
           VALUES ($1, 'mock', $2, $3, 1000, 'NGN', $4, $5, $5)`,
          [randomUUID(), `dsp_${randomUUID()}`, tipId, status, createdAt],
        ),
      );
    },
    async bank(owner, hash, { business = false, provider = 'mock' } = {}) {
      await query(
        `INSERT INTO payout_destinations (id, profile_id, business_id, provider, destination_reference,
           bank_code, bank_name, account_last4, status, account_hash)
         VALUES ($1, $2, $3, $6, $4, '058', 'Test Bank', '1234', 'usable', $5)`,
        [
          randomUUID(),
          business ? null : owner,
          business ? owner : null,
          `dest_${randomUUID()}`,
          hash,
          provider,
        ],
      );
    },
    async code(userId, text, { off = false, custom = false } = {}) {
      const id = randomUUID();
      await query(
        `INSERT INTO referral_codes (id, code, user_id, custom, switched_off_at) VALUES ($1, $2, $3, $4, $5)`,
        [id, text, userId, custom, off ? NOW : null],
      );
      return id;
    },
    /** A referral: `referred` joined through `referrer`'s code (made if the referrer has none). */
    async referral(
      referrer,
      referred,
      { createdAt = NOW, basis = 'cookie', codeId } = {},
    ) {
      const code =
        codeId ??
        (await world.codeOf(referrer)) ??
        (await world.code(
          referrer,
          `C${randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase()}`,
        ));
      const id = randomUUID();
      await query(
        `INSERT INTO referral_attributions (id, user_id, code_id, referrer_user_id, basis, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, referred, code, referrer, basis, createdAt],
      );
      return id;
    },
    async codeOf(userId) {
      const [row] = await rows(
        `SELECT id FROM referral_codes WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [userId],
      );
      return row?.id ?? null;
    },
    async attribution(id) {
      const [row] = await rows(
        `SELECT * FROM referral_attributions WHERE id = $1`,
        [id],
      );
      return row;
    },
    async flags(id) {
      return rows(
        `SELECT kind, resolved_at, resolution FROM referral_flags WHERE attribution_id = $1 ORDER BY kind`,
        [id],
      );
    },
    async audit(action) {
      return rows(`SELECT * FROM audit_events WHERE action = $1 ORDER BY seq`, [
        action,
      ]);
    },
    async staff() {
      return world.user();
    },
  };
  return world;
}
