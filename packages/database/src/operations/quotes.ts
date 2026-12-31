import {
  AmountOutOfRangeError,
  FEE_FREE_VERSION_SUFFIX,
  assertCurrency,
  dollarCardFee,
  dollarTipValue,
  feePolicyForPlan,
  planShareBps,
  priceAppFee,
  priceTip,
  rateAfterCushion,
  waivedFeeVersion,
  type AppFeeSetting,
  type FeeBreakdown,
} from '@tipme/domain';
import { and, eq, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  feeFreeCredits,
  oauthApps,
  oauthGrants,
  profiles,
  tipDollarCharges,
  tipQuotes,
} from '../schema.js';
import { dollarsOf, type DollarChargeRow } from './dollar-charge.js';
import type { DollarRateReading } from './dollar-rate.js';
import type { DollarTipSettingsRow } from './dollar-tip-settings.js';
import { appFeeCapInForce, feeSettingOf } from './app-fee-settings.js';
import { cardCostInForce } from './card-cost-settings.js';
import { shareInForce } from './share-at-tip.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { opsPageByHandle, tipAmountsOf } from './profiles.js';
import { personOf } from './owner.js';
import { planFeeRatesInForce } from './plan-fee-rates.js';
import {
  appOwnerOnCollect,
  collectionModeOf,
  decideCollectionMode,
  type CollectionMode,
} from './collection-mode.js';
import { refuseOverHoldingCap } from './collect-guards.js';
import { feeWaiverFor } from './fee-waivers.js';
import { tipWaiversPausedNow } from './fee-waiver-pause.js';

export const QUOTE_TTL_MS = 15 * 60 * 1000;

export interface QuoteResult {
  quoteId: string;
  profileId: string;
  handle: string;
  displayName: string;
  currency: string;
  breakdown: FeeBreakdown;
  feePolicyVersion: string;
  /** TipMe's fee is waived on this quote (a fee-free reward, or a fee waiver). */
  feeFree: boolean;
  /** Fee waivers (W7): the TipMe-pays rule this quote was priced under; null for every other. */
  feeWaiverId: string | null;
  expiresAt: Date;
  /** Business release 2 (R2-C2): the share in force at the business, shown before paying. */
  share?: { businessBps: number; businessName: string };
  /** You collect (R7): the recipient's mode, fixed on this quote. */
  collectionMode: CollectionMode;
  /**
   * App fees (public API step 9): the app's fee on top of the tip, fixed on this quote; null with
   * none. `breakdown.payerTotalMinor` is the tip alone; the supporter pays tip + `feeMinor`.
   */
  appFee: { appName: string; feeMinor: bigint } | null;
  /** A tip from abroad (ADR-0018): what the card is charged, in cents; null on a naira tip. */
  charge: DollarChargeRow | null;
}

/**
 * A tip from abroad (ADR-0018): the tip in cents, priced with these settings and this reading. The
 * caller has checked that dollar tips are open and that the amount is at least the smallest one.
 */
export interface DollarQuote {
  tipMinor: bigint;
  settings: DollarTipSettingsRow;
  reading: DollarRateReading;
}

/** The largest naira tip a request can name, 12 digits of kobo: a dollar tip is worth no more. */
const LARGEST_TIP_MINOR = 999_999_999_999n;

/** A quote made by an OAuth app's checkout (step 8 and 9): its app, grant and the fee it asked. */
export interface QuoteApp {
  appId: string;
  grantId: string;
  /** The checkout's `app_fee`, or null for the app's setting. */
  asked: AppFeeSetting | null;
  /** The `developer_app_fees` switch, read once by the caller. */
  feesOn: boolean;
}

type QuoteInput = {
  handle: string;
  currency: string;
  now?: Date;
  /** The business membership the tip page is for (TipMe for businesses). */
  businessMemberId?: string;
  /** The `business` and `business_shares` switches. Off unless passed: no share is ever looked up. */
  sharesOn?: boolean;
  /**
   * Fee waivers (W6): the active adapter (`PAYMENT_PROVIDER`), whose reserve readings can pause tip
   * waivers. Required; a caller without one (untyped tests) reads as "no reading", never paused.
   */
  activeProvider: string;
  /** Public API: the app whose checkout this is (its custom rate, its fee). */
  app?: QuoteApp;
} & (
  | { tipMinor: bigint; dollars?: undefined }
  | { dollars: DollarQuote; tipMinor?: undefined }
) &
  (
    | {
        /**
         * The `you_collect` switch, read once for this quote. Off, the quote takes the recipient's
         * mode as it stands (undecided is `direct`) and decides nothing.
         */
        youCollectOn: false;
      }
    | {
        /** On, an undecided recipient is decided once (R7), against this provider's accounts. */
        youCollectOn: true;
        provider: string;
        environment: string;
      }
  );

/** A page anyone can tip: live, public and active. Nothing else is told apart from an unknown one. */
const tippable = (handle: string) =>
  and(
    eq(profiles.handleLower, handle.toLowerCase()),
    eq(profiles.status, 'active'),
    eq(profiles.pageState, 'live'),
    eq(profiles.visibility, 'public'),
  );

/** The page a quote for this handle would be for; null when a quote would find none. */
export function quotablePageOf(
  db: Database,
  handle: string,
): Promise<string | null> {
  return guarded(async () => {
    const [row] = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(tippable(handle));
    return row?.id ?? null;
  });
}

/** Server-side price for a tip. Hidden, suspended and unknown profiles are indistinguishable. */
export function createQuote(
  db: Database,
  input: QuoteInput,
): Promise<QuoteResult> {
  return guarded(() => quote(db, input));
}

async function quote(db: Database, input: QuoteInput): Promise<QuoteResult> {
  try {
    assertCurrency(input.currency);
  } catch {
    throw new OperationError('AMOUNT_OUT_OF_RANGE');
  }
  const { dollars } = input;
  const dollarCharge = dollars ? priceDollars(dollars) : null;
  const tipMinor = dollarCharge?.nairaMinor ?? input.tipMinor ?? 0n;
  // One instant for the whole quote: the rates, the waiver, the cap check and the expiry.
  const now = input.now ?? new Date();
  const [profile] = await db
    .select({
      id: profiles.id,
      handle: profiles.handle,
      displayName: profiles.displayName,
      plan: profiles.plan,
      tipPresetsMinor: profiles.tipPresetsMinor,
      minTipMinor: profiles.minTipMinor,
      customFeeBps: profiles.customFeeBps,
    })
    .from(profiles)
    .where(tippable(input.handle));
  if (!profile) throw new OperationError('PROFILE_NOT_FOUND');
  // The page's own naira minimum doesn't refuse a dollar tip, which has its own (ADR-0018).
  const minTipMinor = dollars
    ? undefined
    : BigInt(tipAmountsOf(profile).minMinor);
  // The recipient's plan picks the rate (owner, 12 Nov 2026), at the rates in force now: the admin
  // setting, Free 5% and Pro 3% to start (owner, 18 Nov 2026), or those coded defaults when none is
  // stored. The quote records the rate in its version and amounts, so a later plan or rate change
  // never alters this price. A share staff set for this account (ADR-0014) applies only below it.
  const plan = profile.plan === 'pro' ? 'pro' : 'free';
  const rates = await planFeeRatesInForce(db, now);
  const policy = feePolicyForPlan(plan, rates);
  // Public API step 9 (decision 10): an app's agreed rate replaces the plan rate and the account's
  // own custom rate on tips through that app (a fee waiver or fee-free credit still wins, below).
  const appRate = input.app ? await appCustomRate(db, input.app.appId) : null;
  const { bps: shareBps, custom } =
    appRate !== null
      ? { bps: BigInt(appRate), custom: BigInt(appRate) }
      : planShareBps(
          plan,
          profile.customFeeBps === null ? null : BigInt(profile.customFeeBps),
          rates,
        );
  const baseVersion =
    custom === null ? policy.version : `${policy.version}-custom-${custom}`;
  let breakdown: FeeBreakdown;
  try {
    // A Pro page's own minimum (PR-012), enforced here whatever the page showed.
    breakdown = priceTip(tipMinor, policy, { minTipMinor, shareBps });
  } catch (error) {
    if (error instanceof AmountOutOfRangeError)
      throw new OperationError('AMOUNT_OUT_OF_RANGE');
    throw error;
  }
  const expiresAt = new Date(now.getTime() + QUOTE_TTL_MS);
  const quoteId = newId();
  const priced = breakdown;
  // Fee-free tips are granted by staff (ADR-0014) and honoured while credits last. Open
  // fee-free quotes reserve their credit, under a lock on the credits row, so quotes made before
  // any of them is paid can never use more credits than were granted.
  const {
    waivedPlatformFeeMinor,
    finalBreakdown,
    feePolicyVersion,
    feeWaiverId,
    shared,
    collectionMode,
    appFee,
  } = await db.transaction(async (tx) => {
    let waived = 0n;
    let chosen = priced;
    let version: string = baseVersion;
    let ruleId: string | null = null;
    const share = priced.platformFeeMinor + priced.providerFeeMinor;
    // Fee waivers (§4, W7): a TipMe-pays tip rule beats a custom rate and fee-free credits, unless
    // TipMe's balance at the partner reads low (W6). It neither reserves nor uses a credit.
    const waiver = await feeWaiverFor(tx, {
      owner: { profileId: profile.id },
      fee: 'tip',
      now,
    });
    if (
      waiver.payer === 'tipme' &&
      waiver.ruleId !== null &&
      !(await tipWaiversPausedNow(tx, input.activeProvider))
    ) {
      // What the plan or custom rate would have taken, processing included (as a credit stores).
      waived = share;
      chosen = priceTip(tipMinor, policy, {
        feeFree: true,
        minTipMinor,
      });
      version = waivedFeeVersion(baseVersion, waiver.ruleId);
      ruleId = waiver.ruleId;
    }
    const [credits] =
      ruleId === null
        ? await tx
            .select({ remaining: feeFreeCredits.remaining })
            .from(feeFreeCredits)
            .where(eq(feeFreeCredits.profileId, profile.id))
            .for('update')
        : [];
    if (ruleId === null && (credits?.remaining ?? 0) > 0 && share > 0n) {
      const open = await openFeeFreeQuotes(
        tx,
        profile.id,
        expiresAt.getTime() - QUOTE_TTL_MS,
      );
      if ((credits?.remaining ?? 0) - open.count > 0) {
        // TipMe gives up its whole share, the processing it would have paid from it included.
        waived = share;
        chosen = priceTip(tipMinor, policy, {
          feeFree: true,
          minTipMinor,
        });
        version = `${baseVersion}${FEE_FREE_VERSION_SUFFIX}`;
      }
    }
    // Fixed on the quote, so the intent can tell whether the supporter saw the split in force.
    const shared = input.sharesOn
      ? await shareInForce(tx, profile.id, input.businessMemberId)
      : null;
    // Fixed on the quote: every later step reads this, never the profile's mode then.
    const collectionMode = input.youCollectOn
      ? await decideCollectionMode(tx, {
          profileId: profile.id,
          switchOn: true,
          provider: input.provider,
          environment: input.environment,
        })
      : await collectionModeOf(tx, profile.id);
    // Dollars are only ever taken on TipMe's own account.
    if (dollars && collectionMode !== 'collect')
      throw new OperationError('DOLLAR_TIPS_CLOSED');
    // You collect (Task 12, spec §2.1 step 7, P31): a collect page takes no tip that would take
    // what is held, with its tips still being paid, past the holding cap, until the recipient is
    // verified. Here as a courtesy; the intent's check binds. A direct page is never asked.
    if (collectionMode === 'collect')
      await refuseOverHoldingCap(tx, {
        profileId: profile.id,
        now,
        addMinor: chosen.recipientNetMinor,
        binding: false,
      });
    // App fees (step 9): only for a grant's checkout to a recipient TipMe collects for, with the
    // switch on and a cap stored; priced at Pay, never refused here (Review Focus 4, 5).
    const appFee =
      input.app && input.app.feesOn && collectionMode === 'collect'
        ? await priceQuoteAppFee(tx, input.app, chosen.tipMinor, now)
        : null;
    await tx.insert(tipQuotes).values({
      id: quoteId,
      shareAgreementId: shared?.agreementId ?? null,
      profileId: profile.id,
      currency: input.currency,
      tipMinor: chosen.tipMinor,
      platformFeeMinor: chosen.platformFeeMinor,
      providerFeeMinor: chosen.providerFeeMinor,
      payerTotalMinor: chosen.payerTotalMinor + (appFee?.feeMinor ?? 0n),
      recipientNetMinor: chosen.recipientNetMinor,
      feePolicyVersion: version,
      waivedPlatformFeeMinor: waived,
      feeWaiverId: ruleId,
      collectionMode,
      // A grant's quote names its app even with no fee: its tips came through the app.
      appId: input.app?.appId ?? null,
      appFeeMinor: appFee?.feeMinor ?? 0n,
      appFeeProcessingMinor: appFee?.processingMinor ?? 0n,
      appFeeProcessingPayer: appFee ? appFee.payer : null,
      expiresAt,
    });
    if (dollars && dollarCharge)
      await tx.insert(tipDollarCharges).values({
        quoteId,
        currency: 'USD',
        tipMinor: dollars.tipMinor,
        cardFeeMinor: dollarCharge.cardFeeMinor,
        totalMinor: dollars.tipMinor + dollarCharge.cardFeeMinor,
        rateMinor: dollarCharge.rateMinor,
        settingId: dollars.settings.id,
        readingId: dollars.reading.id,
      });
    return {
      waivedPlatformFeeMinor: waived,
      finalBreakdown: chosen,
      feePolicyVersion: version,
      feeWaiverId: ruleId,
      shared,
      collectionMode,
      appFee,
    };
  });
  breakdown = finalBreakdown;
  return {
    quoteId,
    profileId: profile.id,
    handle: profile.handle,
    displayName: profile.displayName,
    currency: input.currency,
    breakdown,
    feePolicyVersion,
    // A waived quote is fee-free even when nothing was waived (a 0% custom rate, ruling R8).
    feeFree: waivedPlatformFeeMinor > 0n || feeWaiverId !== null,
    feeWaiverId,
    expiresAt,
    collectionMode,
    appFee: appFee
      ? { appName: appFee.appName, feeMinor: appFee.feeMinor }
      : null,
    charge:
      dollars && dollarCharge
        ? {
            currency: 'USD',
            tipMinor: dollars.tipMinor,
            cardFeeMinor: dollarCharge.cardFeeMinor,
            totalMinor: dollars.tipMinor + dollarCharge.cardFeeMinor,
          }
        : null,
    ...(shared
      ? {
          share: {
            businessBps: shared.businessBps,
            businessName: shared.businessName,
          },
        }
      : {}),
  };
}

/**
 * A dollar tip's naira value, whole naira rounded down, and the card fee on top in cents. Fixed here:
 * the rate moving later changes neither.
 */
function priceDollars({ tipMinor, settings, reading }: DollarQuote): {
  nairaMinor: bigint;
  cardFeeMinor: bigint;
  rateMinor: bigint;
} {
  if (tipMinor < settings.minMinor || tipMinor <= 0n)
    throw new OperationError('AMOUNT_OUT_OF_RANGE');
  const rateMinor = rateAfterCushion(
    reading.rateMinor,
    BigInt(settings.cushionBps),
  );
  const nairaMinor = dollarTipValue(tipMinor, rateMinor);
  if (nairaMinor > LARGEST_TIP_MINOR)
    throw new OperationError('AMOUNT_OUT_OF_RANGE');
  const cardFeeMinor = dollarCardFee(tipMinor, {
    rateBps: BigInt(settings.cardRateBps),
    fixedMinor: settings.cardFixedMinor,
  });
  return { nairaMinor, cardFeeMinor, rateMinor };
}

/** What the provider must be asked to charge for a quote. */
export function findQuoteCharge(
  db: Database,
  quoteId: string,
): Promise<{
  profileId: string;
  payerTotalMinor: bigint;
  platformFeeMinor: bigint;
  providerFeeMinor: bigint;
  currency: string;
  /** You collect: the mode the quote was made under, which the checkout follows. */
  collectionMode: CollectionMode;
  expiresAt: Date;
  /** Profit guards: the card cost in force at this moment picks the quote's checkout methods. */
  createdAt: Date;
  /** A tip from abroad: what the card is charged instead of the naira amounts; null on a naira tip. */
  charge: DollarChargeRow | null;
} | null> {
  return guarded(async () => {
    const [row] = await db
      .select({
        dollars: tipDollarCharges,
        profileId: tipQuotes.profileId,
        payerTotalMinor: tipQuotes.payerTotalMinor,
        platformFeeMinor: tipQuotes.platformFeeMinor,
        providerFeeMinor: tipQuotes.providerFeeMinor,
        currency: tipQuotes.currency,
        collectionMode: tipQuotes.collectionMode,
        expiresAt: tipQuotes.expiresAt,
        createdAt: tipQuotes.createdAt,
      })
      .from(tipQuotes)
      .leftJoin(tipDollarCharges, eq(tipDollarCharges.quoteId, tipQuotes.id))
      .where(eq(tipQuotes.id, quoteId));
    if (!row) return null;
    const { dollars, ...quote } = row;
    return {
      ...quote,
      charge: dollarsOf(dollars),
      profileId: personOf(row.profileId),
      collectionMode: row.collectionMode === 'collect' ? 'collect' : 'direct',
    };
  });
}

/**
 * TipMe's fee on a tip to this page if it were quoted now, in basis points; null when none would be
 * taken. The quote's own rules (waiver, fee-free credits, plan or custom rate), read and never
 * written or reserved, so a public page can say it before an amount is chosen.
 */
export function tipFeeBpsNow(
  db: Database,
  input: { profileId: string; activeProvider: string; now?: Date },
): Promise<number | null> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const now = input.now ?? new Date();
      const [page] = await tx
        .select({
          plan: profiles.plan,
          customFeeBps: profiles.customFeeBps,
          credits: feeFreeCredits.remaining,
        })
        .from(profiles)
        .leftJoin(feeFreeCredits, eq(feeFreeCredits.profileId, profiles.id))
        .where(eq(profiles.id, input.profileId));
      if (!page) return null;
      const { bps } = planShareBps(
        page.plan === 'pro' ? 'pro' : 'free',
        page.customFeeBps === null ? null : BigInt(page.customFeeBps),
        await planFeeRatesInForce(tx, now),
      );
      if (bps === 0n) return null;
      const waiver = await feeWaiverFor(tx, {
        owner: { profileId: input.profileId },
        fee: 'tip',
        now,
      });
      if (
        waiver.payer === 'tipme' &&
        waiver.ruleId !== null &&
        !(await tipWaiversPausedNow(tx, input.activeProvider))
      )
        return null;
      const credits = page.credits ?? 0;
      if (credits > 0) {
        const open = await openFeeFreeQuotes(
          tx,
          input.profileId,
          now.getTime(),
        );
        if (credits > open.count) return null;
      }
      return Number(bps);
    }),
  );
}

/**
 * Fee-free quotes still open (not expired, not paid, not failed): each holds a credit. A waived
 * quote (W7) holds none.
 */
async function openFeeFreeQuotes(
  tx: Tx,
  profileId: string,
  nowMs: number,
): Promise<{ count: number; waivedMinor: bigint }> {
  const result = await tx.execute<{ n: number; waived: string }>(sql`
    SELECT COUNT(*)::int AS n, COALESCE(SUM(q.waived_platform_fee_minor), 0)::text AS waived
      FROM tip_quotes q
      LEFT JOIN payment_intents i ON i.quote_id = q.id
      LEFT JOIN tips t ON t.intent_id = i.id
     WHERE q.profile_id = ${profileId} AND q.waived_platform_fee_minor > 0
       AND q.fee_waiver_id IS NULL
       AND q.expires_at > ${new Date(nowMs).toISOString()}::timestamptz
       AND (t.id IS NULL OR t.status IN ('AWAITING_PAYMENT', 'PENDING_VERIFICATION'))`);
  const row = result.rows[0];
  return { count: row?.n ?? 0, waivedMinor: BigInt(row?.waived ?? '0') };
}

/** The current handle, lower-cased, of the page a quote is for; null when there is no such quote. */
export function quoteHandleOf(
  db: Database,
  quoteId: string,
): Promise<string | null> {
  return guarded(async () => {
    const [row] = await db
      .select({ handle: profiles.handleLower })
      .from(tipQuotes)
      .innerJoin(profiles, eq(profiles.id, tipQuotes.profileId))
      .where(eq(tipQuotes.id, quoteId));
    return row?.handle ?? null;
  });
}

/** A handle or old handle as the page's current handle, lower-cased; null when there is no page. */
export async function pageHandleOf(
  db: Database,
  raw: string,
): Promise<string | null> {
  const page = await opsPageByHandle(db, raw);
  return page ? page.handle.toLowerCase() : null;
}

/** An app's agreed TipMe rate (F9), or null: each recipient's plan rate. */
async function appCustomRate(
  db: Database,
  appId: string,
): Promise<number | null> {
  const [row] = await db
    .select({ bps: oauthApps.customFeeBps })
    .from(oauthApps)
    .where(eq(oauthApps.id, appId));
  return row?.bps ?? null;
}

/** The app's fee setting and the fee this grant allowed, read together; null if either is gone. */
export async function appFeeTermsOf(
  db: Database | Tx,
  appId: string,
  grantId: string,
): Promise<{
  appName: string;
  setting: AppFeeSetting;
  allowed: AppFeeSetting;
} | null> {
  const [row] = await db
    .select({
      appName: oauthApps.name,
      kind: oauthApps.feeKind,
      bps: oauthApps.feeBps,
      amountMinor: oauthApps.feeAmountMinor,
      allowedKind: oauthGrants.allowedFeeKind,
      allowedBps: oauthGrants.allowedFeeBps,
      allowedAmountMinor: oauthGrants.allowedFeeAmountMinor,
    })
    .from(oauthGrants)
    .innerJoin(oauthApps, eq(oauthApps.id, oauthGrants.appId))
    .where(and(eq(oauthGrants.id, grantId), eq(oauthGrants.appId, appId)));
  if (!row) return null;
  return {
    appName: row.appName,
    setting: feeSettingOf(row),
    allowed: feeSettingOf({
      kind: row.allowedKind,
      bps: row.allowedBps,
      amountMinor: row.allowedAmountMinor,
    }),
  };
}

/**
 * The app fee on a quote made at Pay: the app's setting (or the checkout's asked fee) cut to the
 * person's allowed fee and the cap in force now; processing at the card rate in force. Null when no
 * cap is stored or the fee comes to nothing. The hosted page previews it the same way before Pay.
 */
export async function priceQuoteAppFee(
  tx: Database | Tx,
  app: QuoteApp,
  tipMinor: bigint,
  now: Date,
): Promise<{
  appName: string;
  feeMinor: bigint;
  processingMinor: bigint;
  payer: 'app' | 'tipme';
} | null> {
  const cap = await appFeeCapInForce(tx, now);
  if (!cap) return null;
  // I-3 (owner, 21 Dec 2026, option 1): never a fee whose owner can't be paid. An owner no longer on
  // You collect means no fee; the hosted page shows none, and a page that showed one reads again.
  if (!(await appOwnerOnCollect(tx, app.appId))) return null;
  const terms = await appFeeTermsOf(tx, app.appId, app.grantId);
  if (!terms) return null;
  const { cost } = await cardCostInForce(tx, now);
  const priced = priceAppFee({
    tipMinor,
    setting: terms.setting,
    allowed: terms.allowed,
    asked: app.asked,
    capBps: BigInt(cap.capBps),
    processing: { payer: cap.processingPayer, rateBps: cost.rateBps },
    atPay: true,
  });
  if ('refused' in priced || priced.feeMinor === 0n) return null;
  return { appName: terms.appName, ...priced };
}
