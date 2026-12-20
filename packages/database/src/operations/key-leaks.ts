import { createHash } from 'node:crypto';
import { parseApiKey, type KeyAlertOutcome } from '@tipme/contracts';
import { and, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { apiKeys, developerKeyAlerts, users } from '../schema.js';
import {
  findApiKeyByHash,
  hashApiKey,
  queueSecretKeyInBrowserMailIn,
} from './api-keys.js';
import { recordAudit } from './audit.js';
import { newId } from './ids.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';

/*
 * Public API step 10: keys found in public. GitHub secret scanning reports each TipMe secret key it
 * finds in a public repository, gist, issue or log (decisions 6 and 7); TipMe's own refusal of a
 * secret key sent from a browser is recorded too (decision 8). One alert per key and place, so a
 * report GitHub sends again, or a token listed twice in one batch, records and mails nothing new.
 * Never the key itself: only its row, and the public address GitHub sent.
 */

export type GithubLabel = 'true_positive' | 'false_positive';

export interface GithubLeakResult {
  label: GithubLabel;
  /** The key's public id when TipMe made it; null otherwise. */
  keyId: string | null;
  /** What was done now; null when nothing was (not a secret key, or already recorded here). */
  outcome: KeyAlertOutcome | null;
}

const sha256Hex = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

/** The address GitHub sent, kept only when it is an https address of a sane length. */
const keptUrl = (url: string | null): string | null =>
  url !== null && url.length <= 2048 && /^https:\/\/\S+$/.test(url)
    ? url
    : null;

/** GitHub's `source` (commit, content, gist_content…), kept only when short and plain. */
const keptSource = (source: string | null): string | null =>
  source !== null && /^[a-z0-9_.:-]{1,40}$/i.test(source) ? source : null;

/** The owner's verified address, or null. */
export async function ownerEmail(
  tx: Tx,
  userId: string,
): Promise<string | null> {
  const [row] = await tx
    .select({ email: users.email })
    .from(users)
    .where(
      and(
        eq(users.id, userId),
        isNotNull(users.emailVerifiedAt),
        isNull(users.deletedAt),
      ),
    );
  return row?.email ?? null;
}

/**
 * One token from a GitHub report. Shape and checksum first (no read for noise); then the hash. A
 * live secret key that still works (or is in its roll overlap) is revoked in the same transaction
 * that records the alert and queues the owner's email; a test secret key is kept and the owner
 * emailed; a key already revoked is recorded with no email. A publishable key TipMe made answers
 * true_positive with no action (publishable keys are meant to be public). `find` is the lookup,
 * replaceable so a test can prove noise never reaches it.
 */
export async function recordGithubLeak(
  db: Database,
  sealing: MailSealing,
  input: {
    token: string;
    source: string | null;
    url: string | null;
    now?: Date;
  },
  deps: { find: typeof findApiKeyByHash } = { find: findApiKeyByHash },
): Promise<GithubLeakResult> {
  const parsed = parseApiKey(input.token);
  if (!parsed) return { label: 'false_positive', keyId: null, outcome: null };
  const found = await deps.find(db, hashApiKey(input.token));
  if (!found) return { label: 'false_positive', keyId: null, outcome: null };
  if (found.kind !== 'secret')
    return { label: 'true_positive', keyId: found.publicId, outcome: null };
  const now = input.now ?? new Date();
  const url = keptUrl(input.url);
  const dedupe = `github:${sha256Hex(url ?? '')}`;
  const outcome = await db.transaction(async (tx) => {
    const [key] = await tx
      .select({
        userId: apiKeys.userId,
        name: apiKeys.name,
        mode: apiKeys.mode,
        last4: apiKeys.last4,
        revokedAt: apiKeys.revokedAt,
        expiresAt: apiKeys.expiresAt,
      })
      .from(apiKeys)
      .where(eq(apiKeys.id, found.uuid))
      .for('update');
    if (!key) return null;
    const working =
      key.revokedAt === null && (key.expiresAt === null || key.expiresAt > now);
    const outcome: KeyAlertOutcome = !working
      ? 'already_revoked'
      : key.mode === 'test'
        ? 'kept_test'
        : 'revoked';
    // A kept test key emails its owner once a key and UTC day, however many places it is found in
    // (review m2); every place is still recorded. A live key emails once: later reports find it
    // already revoked.
    const mailDedupe =
      outcome === 'kept_test'
        ? `api_key_leaked:${found.uuid}:test:${now.toISOString().slice(0, 10)}`
        : `api_key_leaked:${found.uuid}:${dedupe}`;
    const toldToday =
      outcome === 'kept_test' &&
      (
        await tx.execute(
          sql`SELECT 1 FROM mail_messages WHERE dedupe_key = ${mailDedupe} LIMIT 1`,
        )
      ).rows.length > 0;
    const email =
      outcome === 'already_revoked' || toldToday
        ? null
        : await ownerEmail(tx, key.userId);
    const [inserted] = await tx
      .insert(developerKeyAlerts)
      .values({
        id: newId(),
        keyId: found.uuid,
        kind: 'github',
        outcome,
        source: keptSource(input.source),
        url,
        dedupe,
        ownerEmailed: email !== null,
        foundAt: now,
      })
      .onConflictDoNothing({
        target: [developerKeyAlerts.keyId, developerKeyAlerts.dedupe],
      })
      .returning({ id: developerKeyAlerts.id });
    if (!inserted) return null;
    if (outcome === 'revoked') {
      await tx
        .update(apiKeys)
        .set({ revokedAt: now, revokedReason: 'github', revokedBy: null })
        .where(eq(apiKeys.id, found.uuid));
      await recordAudit(tx, {
        staffUserId: null,
        action: 'api_key.github_revoke',
        subjectType: 'api_key',
        subjectId: found.publicId,
        reason: 'GitHub secret scanning found the key in public.',
        now,
      });
    }
    if (email)
      await enqueueMail(tx, sealing, {
        type: 'api_key_leaked',
        to: email,
        userId: key.userId,
        data: {
          name: key.name,
          mode: key.mode,
          last4: key.last4,
          revoked: outcome === 'revoked',
          url,
        },
        dedupeKey: mailDedupe,
        now,
      });
    return outcome;
  });
  return { label: 'true_positive', keyId: found.publicId, outcome };
}

/**
 * A secret key refused from a browser (decision 8), once its owner's email is queued: one alert per
 * key and UTC day. Never throws for a repeat.
 */
export async function recordBrowserLeak(
  db: Database | Tx,
  input: { keyUuid: string; now?: Date },
): Promise<boolean> {
  const now = input.now ?? new Date();
  const inserted = await db
    .insert(developerKeyAlerts)
    .values({
      id: newId(),
      keyId: input.keyUuid,
      kind: 'browser',
      outcome: 'refused_browser',
      source: null,
      url: null,
      dedupe: `browser:${now.toISOString().slice(0, 10)}`,
      ownerEmailed: true,
      foundAt: now,
    })
    .onConflictDoNothing({
      target: [developerKeyAlerts.keyId, developerKeyAlerts.dedupe],
    })
    .returning({ id: developerKeyAlerts.id });
  return inserted.length > 0;
}

/**
 * A secret key refused from a browser: its owner's email (once a day, as before) and the leak alert
 * (decision 8) in one transaction, so staff see exactly the refusals the owner was told about.
 */
export async function refuseBrowserKey(
  db: Database,
  sealing: MailSealing,
  input: { keyUuid: string; now?: Date },
): Promise<boolean> {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    const queued = await queueSecretKeyInBrowserMailIn(tx, sealing, {
      keyUuid: input.keyUuid,
      now,
    });
    if (queued) await recordBrowserLeak(tx, { keyUuid: input.keyUuid, now });
    return queued;
  });
}

/** Alerts are kept one year (decision 9): deletes older ones, in batches. Returns how many. */
export async function purgeKeyAlerts(
  db: Database,
  before: Date,
  { batch = 5_000 }: { batch?: number } = {},
): Promise<number> {
  let total = 0;
  for (;;) {
    const deleted = await db.execute<{ id: string }>(sql`
      DELETE FROM ${developerKeyAlerts} WHERE id IN (
        SELECT id FROM ${developerKeyAlerts} WHERE ${lt(developerKeyAlerts.foundAt, before)} LIMIT ${batch}
      ) RETURNING id`);
    total += deleted.rows.length;
    if (deleted.rows.length < batch) return total;
  }
}
