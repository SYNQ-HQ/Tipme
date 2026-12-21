/*
 * App fees on the consent screen (public API step 9, plan Task 7, decisions 2 and 3; board F5). The
 * fee a person is asked to allow, and whether it is new to them: the grant keeps the fee they allowed
 * (`oauth_grants.allowed_fee_*`), and checkouts never charge more (`min(app setting, allowed, cap)`).
 * A higher app fee (any change where a ₦5,000 tip would pay more) shows the screen again with the fee
 * marked New; a lower one applies at once with no screen.
 */
import type { AuthorizeFee } from '@tipme/contracts';
import { appFeeMinorOf, type AppFeeSetting } from '@tipme/domain';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { oauthApps, oauthGrants, profiles } from '../schema.js';
import { appFeesOpen, feeSettingOf } from './app-fee-settings.js';
import { collectionModeOf } from './collection-mode.js';

/** The tip the "would a supporter pay more" comparison is made on (board F5's example). */
const SAMPLE_TIP_MINOR = 500_000n;

export interface ConsentFee {
  /** What the screen shows; null with no fee (none set, test mode, or app fees closed). */
  fee: AuthorizeFee | null;
  /** The screen must show (the fee is new or higher than the one allowed). */
  raised: boolean;
  /** What Allow stores on the grant. */
  allow: AppFeeSetting;
}

const NONE: AppFeeSetting = { kind: 'none' };

/** The consent fee for this app, person and mode, as things stand now. Writes nothing. */
export async function consentFeeOf(
  db: Database | Tx,
  i: { appUuid: string; userId: string; mode: 'live' | 'test'; now?: Date },
): Promise<ConsentFee> {
  const nothing: ConsentFee = { fee: null, raised: false, allow: NONE };
  // Test mode moves no money: nothing to allow.
  if (i.mode !== 'live') return nothing;
  if (!(await appFeesOpen(db, i.now ?? new Date()))) return nothing;
  const [app] = await db
    .select({
      kind: oauthApps.feeKind,
      bps: oauthApps.feeBps,
      amountMinor: oauthApps.feeAmountMinor,
    })
    .from(oauthApps)
    .where(eq(oauthApps.id, i.appUuid));
  if (!app) return nothing;
  const setting = feeSettingOf(app);
  if (setting.kind === 'none') return nothing;
  // Decision 2: TipMe doesn't collect for them, so no fee reaches their tips.
  const [page] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.userId, i.userId));
  if (!page || (await collectionModeOf(db, page.id)) !== 'collect')
    return { fee: { none: 'route' }, raised: false, allow: NONE };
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
  const raised =
    appFeeMinorOf(setting, SAMPLE_TIP_MINOR) >
    appFeeMinorOf(allowed, SAMPLE_TIP_MINOR);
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
  };
}
