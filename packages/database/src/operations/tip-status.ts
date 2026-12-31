import {
  shownThanks,
  type PagePlan,
  type TipBusinessNote,
  type TipStatusState,
  type TipStatusView,
} from '@tipme/contracts';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import {
  businessMembers,
  oauthApps,
  paymentAttempts,
  paymentIntents,
  profiles,
  tipDollarCharges,
  tipMessages,
  tipQuotes,
  tips,
} from '../schema.js';
import { tipPublicIds } from './api-reads.js';
import { noteWindowStart } from './business-notes.js';
import { dollarChargeView, dollarsOf } from './dollar-charge.js';
import { guarded } from './errors.js';
import { tipIsRecognised } from './supporters.js';
import { paidTipRefund } from './tip-refunds.js';

/** After this long without an answer the supporter is told we are still checking. */
export const CHECKING_AFTER_MS = 2 * 60 * 1000;

/**
 * What a supporter's status screen may show, read only from verified server state. Never the
 * message. A tip that is not final is `waiting`, or `checking` once its attempt is UNKNOWN or two
 * minutes have passed: an unconfirmed payment is never shown as success.
 */
export function tipStatusView(
  db: Database,
  tipId: string,
  now: Date,
  options: {
    /**
     * Public API step 7: carry the paid tip's public `tip_…` id (made now if it has none), for the
     * receipt's tipme:paid message. Only while developer_api is on: with it off the receipt sends no
     * message and no id is made for a receipt view.
     */
    publicId?: boolean;
  } = {},
): Promise<TipStatusView | null> {
  return guarded(async () => {
    const [tip] = await db
      .select({
        status: tips.status,
        intentId: tips.intentId,
        grossMinor: tips.grossMinor,
        currency: tips.currency,
        completedAt: tips.completedAt,
        createdAt: tips.createdAt,
        handle: profiles.handle,
        displayName: profiles.displayName,
        plan: profiles.plan,
        pageStatus: profiles.status,
        pageState: profiles.pageState,
        avatarPath: profiles.avatarPath,
        showPhoto: businessMembers.showPhoto,
        thanksLine: profiles.thanksLine,
        thanksStyle: profiles.thanksStyle,
        thanksSigned: profiles.thanksSigned,
        businessMemberId: tips.businessMemberId,
        collectionMode: tipQuotes.collectionMode,
        appFeeMinor: tipQuotes.appFeeMinor,
        appName: oauthApps.name,
        dollars: tipDollarCharges,
      })
      .from(tips)
      .innerJoin(profiles, eq(profiles.id, tips.profileId))
      .leftJoin(businessMembers, eq(businessMembers.id, tips.businessMemberId))
      // You collect: the mode the tip was quoted under, never the recipient's mode now.
      .leftJoin(paymentIntents, eq(paymentIntents.id, tips.intentId))
      .leftJoin(tipQuotes, eq(tipQuotes.id, paymentIntents.quoteId))
      .leftJoin(oauthApps, eq(oauthApps.id, tipQuotes.appId))
      .leftJoin(tipDollarCharges, eq(tipDollarCharges.quoteId, tipQuotes.id))
      .where(eq(tips.id, tipId));
    if (!tip) return null;
    let state: TipStatusState;
    if (tip.status === 'SUCCEEDED') state = 'paid';
    else if (tip.status === 'FAILED') state = 'declined';
    else if (tip.status === 'CANCELLED') state = 'cancelled';
    else {
      const [attempt] = await db
        .select({
          status: paymentAttempts.status,
          collectedAt: paymentAttempts.collectedAt,
        })
        .from(paymentAttempts)
        .where(eq(paymentAttempts.intentId, tip.intentId))
        .orderBy(desc(paymentAttempts.attemptNumber))
        .limit(1);
      // The provider took the money; only its details are pending.
      state = attempt?.collectedAt
        ? 'collected'
        : attempt?.status === 'UNKNOWN' ||
            now.getTime() - tip.createdAt.getTime() > CHECKING_AFTER_MS
          ? 'checking'
          : 'waiting';
    }
    let reference: string | null = null;
    if (state === 'paid') {
      const [paidAttempt] = await db
        .select({ providerReference: paymentAttempts.providerReference })
        .from(paymentAttempts)
        .where(
          and(
            eq(paymentAttempts.intentId, tip.intentId),
            eq(paymentAttempts.status, 'VERIFIED_SUCCEEDED'),
          ),
        )
        .limit(1);
      // Staff search finds a payment by this ending (ops-search byText).
      reference = paidAttempt?.providerReference
        ? paidAttempt.providerReference.slice(-6).toUpperCase()
        : null;
    }
    // Only whether consent was given; the note's text is never read here.
    let noteMayShow = false;
    if (state === 'paid') {
      const [note] = await db
        .select({ mayShow: tipMessages.mayShow })
        .from(tipMessages)
        .where(eq(tipMessages.tipId, tipId));
      noteMayShow = note?.mayShow === true;
    }
    // Whether the supporter chose to be recognised and it is still on: the receipt then offers the
    // stop. Never the key, its hash or the supporter's id.
    const recognised = state === 'paid' && (await tipIsRecognised(db, tipId));
    // The recipient's line as it is now, not as it was when the tip was made (owner's answer,
    // 5 Nov 2026): an edit, or a page leaving Pro, also changes what older receipts show.
    // A page TipMe suspended shows no line, so an abusive one stops at once; staff cannot edit it.
    const thanks =
      state === 'paid' && tip.pageStatus === 'active'
        ? shownThanks({
            line: tip.thanksLine,
            style: tip.thanksStyle,
            signed: tip.thanksSigned,
            plan: tip.plan as PagePlan,
            displayName: tip.displayName,
          })
        : null;
    // Only for a paid tip made at a business: may the supporter still leave their note (B5)?
    // One small read; the receipt never waits on anything the note needs.
    let businessNote: TipBusinessNote | null = null;
    if (state === 'paid' && tip.businessMemberId && tip.completedAt) {
      const rows = await db.execute<{
        business: string;
        person: string;
        written: boolean;
      }>(sql`
        SELECT b.name AS business, bm.shown_name AS person,
               EXISTS (SELECT 1 FROM business_notes n WHERE n.tip_id = ${tipId}) AS written
          FROM business_members bm
          JOIN business_locations l ON l.id = bm.location_id
          JOIN businesses b ON b.id = l.business_id
         WHERE bm.id = ${tip.businessMemberId}`);
      const row = rows.rows[0];
      if (row)
        businessNote = {
          business: row.business,
          person: row.person,
          written: row.written,
          open:
            !row.written &&
            tip.completedAt.getTime() >= noteWindowStart(now).getTime(),
        };
    }
    // The photo follows the same rules as the public page and the photo route (avatarFor): only
    // while the page is live and not paused, and, for a tip made at a business, only if the person
    // shows their photo there. A removed photo has no path, so it never shows.
    const photo =
      tip.avatarPath &&
      tip.pageState === 'live' &&
      tip.pageStatus === 'active' &&
      tip.showPhoto !== false
        ? tip.avatarPath
        : null;
    // Step 7: the public API's id for a paid tip, made now if it has none, for tipme:paid.
    const publicId =
      state === 'paid' && options.publicId
        ? (await tipPublicIds(db, [tipId])).get(tipId)
        : undefined;
    // A refund TipMe made (owner, 14 Nov 2026), once the partner confirmed it.
    const refund = state === 'paid' ? await paidTipRefund(db, tipId) : null;
    const charge = dollarsOf(tip.dollars);
    return {
      state,
      recipient: {
        handle: tip.handle,
        displayName: tip.displayName,
        ...(photo ? { avatarPath: photo } : {}),
      },
      amountMinor: tip.grossMinor.toString(),
      currency: tip.currency,
      completedAt: tip.completedAt?.toISOString() ?? null,
      reference,
      ...(publicId ? { publicId } : {}),
      ...(noteMayShow ? { noteMayShow: true as const } : {}),
      ...(thanks ? { thanks } : {}),
      ...(recognised ? { recognised: true as const } : {}),
      ...(businessNote ? { businessNote } : {}),
      ...(refund
        ? { refund: { refundedMinor: refund.refundedMinor.toString() } }
        : {}),
      // Ruling P16: the receipt says who was paid (Task 14 shows "Paid to TipMe for {Name}").
      ...(tip.collectionMode === 'collect'
        ? { collectedByTipMe: true as const }
        : {}),
      // App fees (step 9, board F6): the app's fee the supporter paid on top of the tip.
      ...(tip.appFeeMinor !== null && tip.appFeeMinor > 0n && tip.appName
        ? {
            appFee: {
              appName: tip.appName,
              feeMinor: tip.appFeeMinor.toString(),
              paidMinor: (tip.grossMinor + tip.appFeeMinor).toString(),
            },
          }
        : {}),
      // A tip from abroad: what the card is charged, and what went back. The amounts above stay in naira.
      ...(charge
        ? {
            charge: {
              ...dollarChargeView(charge),
              ...(refund?.dollarMinor
                ? { refundedMinor: refund.dollarMinor.toString() }
                : {}),
            },
          }
        : {}),
    };
  });
}

/**
 * What opening a tip's payment on TipMe's own page needs (spec 2026-12-22-own-checkout-design),
 * found by the tip its receipt token names. Null for an unknown tip.
 */
export function findTipPayment(
  db: Database,
  tipId: string,
): Promise<{
  quoteId: string;
  attemptId: string;
  supporterLabel: string | null;
  /** Neither paid, failed nor cancelled, and the provider has not taken the money. */
  payable: boolean;
  /** The page takes tips now: live, and not paused by TipMe. */
  pageOpen: boolean;
} | null> {
  return guarded(async () => {
    const [row] = await db
      .select({
        quoteId: paymentIntents.quoteId,
        attemptId: paymentAttempts.id,
        supporterLabel: tips.payerDisplayLabel,
        tipStatus: tips.status,
        collectedAt: paymentAttempts.collectedAt,
        pageState: profiles.pageState,
        pageStatus: profiles.status,
      })
      .from(tips)
      .innerJoin(profiles, eq(profiles.id, tips.profileId))
      .innerJoin(paymentIntents, eq(paymentIntents.id, tips.intentId))
      .innerJoin(
        paymentAttempts,
        eq(paymentAttempts.intentId, paymentIntents.id),
      )
      .where(eq(tips.id, tipId))
      .orderBy(desc(paymentAttempts.attemptNumber))
      .limit(1);
    if (!row) return null;
    return {
      quoteId: row.quoteId,
      attemptId: row.attemptId,
      supporterLabel: row.supporterLabel,
      // PENDING_VERIFICATION too: a declined card leaves the same payment open to try again.
      payable:
        (row.tipStatus === 'AWAITING_PAYMENT' ||
          row.tipStatus === 'PENDING_VERIFICATION') &&
        row.collectedAt === null,
      pageOpen: row.pageState === 'live' && row.pageStatus === 'active',
    };
  });
}
