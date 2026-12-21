/*
 * App fees on the consent screen (public API step 9, plan Task 7, decisions 2 and 3; board F5). The
 * fee a person is asked to allow, and whether it is new to them: the grant keeps the fee they allowed
 * (`oauth_grants.allowed_fee_*`), and checkouts never charge more (`min(app setting, allowed, cap)`).
 * A higher app fee shows the screen again with the fee marked New; a lower one applies at once with
 * no screen. Higher is judged over every tip (review I-1): a fee of another kind (a fixed amount for
 * a percent, or the other way) is higher on some tip, so it counts as raised; of the same kind, a
 * larger percent or amount. The screen carries a token of the fee it showed; Allow stores that fee
 * only while the token still matches the app's fee now (`consentFeeToken`).
 */
import type { AuthorizeFee } from '@tipme/contracts';
import { createHash } from 'node:crypto';
import type { AppFeeSetting } from '@tipme/domain';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { oauthApps, oauthGrants, profiles } from '../schema.js';
import { appFeesOpen, feeSettingOf } from './app-fee-settings.js';
import { collectionModeOf, userOnCollect } from './collection-mode.js';

/**
 * Whether `setting` can charge more than `allowed` on any tip (review I-1): any fee over none, a fee
 * of another kind, or a larger percent or amount of the same kind.
 */
export function feeRaisedOver(
  setting: AppFeeSetting,
  allowed: AppFeeSetting,
): boolean {
  if (setting.kind === 'none') return false;
  if (allowed.kind !== setting.kind) return true;
  if (setting.kind === 'percent' && allowed.kind === 'percent')
    return setting.bps > allowed.bps;
  if (setting.kind === 'fixed' && allowed.kind === 'fixed')
    return BigInt(setting.amount) > BigInt(allowed.amount);
  return false;
}

/**
 * The token of the fee a consent screen showed for this app and mode (review I-1): a hash of exactly
 * that fee. Allow compares it with the token of the fee now and stores the fee only when they match.
 */
export function consentFeeToken(
  appUuid: string,
  mode: string,
  allow: AppFeeSetting,
): string {
  const fee =
    allow.kind === 'percent'
      ? ['percent', allow.bps]
      : allow.kind === 'fixed'
        ? ['fixed', allow.amount]
        : ['none'];
  return createHash('sha256')
    .update(JSON.stringify(['consent-fee', appUuid, mode, ...fee]))
    .digest('base64url');
}

export interface ConsentFee {
  /** What the screen shows; null with no fee (none set, or app fees closed). */
  fee: AuthorizeFee | null;
  /** The screen must show (the fee is new or higher than the one allowed). */
  raised: boolean;
  /** What Allow stores on the grant. */
  allow: AppFeeSetting;
  /** The token of the shown fee, for Allow to send back; null when no fee is shown. */
  token: string | null;
}

const NONE: AppFeeSetting = { kind: 'none' };

/** The consent fee for this app, person and mode, as things stand now. Writes nothing. */
export async function consentFeeOf(
  db: Database | Tx,
  i: { appUuid: string; userId: string; mode: 'live' | 'test'; now?: Date },
): Promise<ConsentFee> {
  const nothing: ConsentFee = {
    fee: null,
    raised: false,
    allow: NONE,
    token: null,
  };
  // Board F5 (round 4): test mode shows the fee line too, and its grant stores the allowed fee, so
  // test checkouts carry the fee as test money and developers can test fees before going live.
  if (!(await appFeesOpen(db, i.now ?? new Date()))) return nothing;
  const [app] = await db
    .select({
      ownerUserId: oauthApps.ownerUserId,
      kind: oauthApps.feeKind,
      bps: oauthApps.feeBps,
      amountMinor: oauthApps.feeAmountMinor,
    })
    .from(oauthApps)
    .where(eq(oauthApps.id, i.appUuid));
  if (!app) return nothing;
  const setting = feeSettingOf(app);
  if (setting.kind === 'none') return nothing;
  // I-3 (owner, 21 Dec 2026, option 1): an app whose owner isn't on You collect charges no fee, so
  // the screen shows no fee line (as with none) and Allow stores none.
  if (!(await userOnCollect(db, app.ownerUserId))) return nothing;
  // Decision 2: TipMe doesn't collect for them, so no fee reaches their tips.
  const [page] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.userId, i.userId));
  if (!page || (await collectionModeOf(db, page.id)) !== 'collect')
    return { fee: { none: 'route' }, raised: false, allow: NONE, token: null };
  const [grant] = await db
    .select({
      kind: oauthGrants.allowedFeeKind,
      bps: oauthGrants.allowedFeeBps,
      amountMinor: oauthGrants.allowedFeeAmountMinor,
    })
    .from(oauthGrants)
    .where(
      and(
        eq(oauthGrants.appId, i.appUuid),
        eq(oauthGrants.userId, i.userId),
        eq(oauthGrants.mode, i.mode),
        isNull(oauthGrants.revokedAt),
      ),
    );
  const allowed = grant ? feeSettingOf(grant) : NONE;
  const raised = feeRaisedOver(setting, allowed);
  // New only to someone who allowed a lower fee before; a first connection just shows it.
  const isNew = grant !== undefined && raised;
  return {
    fee:
      setting.kind === 'percent'
        ? {
            kind: 'percent',
            bps: setting.bps,
            isNew,
            ...(isNew ? { was: allowed } : {}),
          }
        : {
            kind: 'fixed',
            amount: setting.amount,
            isNew,
            ...(isNew ? { was: allowed } : {}),
          },
    raised,
    allow: setting,
    token: consentFeeToken(i.appUuid, i.mode, setting),
  };
}
