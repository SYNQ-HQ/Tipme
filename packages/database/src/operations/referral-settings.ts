import type { ReferralSettings } from '@tipme/contracts';
import { eq } from 'drizzle-orm';
import type { Database } from '../client.js';
import { referralSettings } from '../schema.js';
import { recordAudit } from './audit.js';
import { guarded, OperationError } from './errors.js';
import { PERMISSION, type Executor } from './referral-admin-shared.js';
import { checkedReason } from './staff.js';

/* Referral links, staff side: the qualifying rule (spec 2026-12-08-referral-links-design §6). */

const DEFAULT_SETTINGS: ReferralSettings = {
  minTips: 2,
  minTotalMinor: 200_000,
  windowDays: 90,
};

/* Settings */

/** The qualifying rule in force; 2 tips, ₦2,000 and 90 days when the row is missing. */
export async function getReferralSettings(
  db: Executor,
): Promise<ReferralSettings> {
  const [row] = await db
    .select()
    .from(referralSettings)
    .where(eq(referralSettings.id, 1));
  if (!row) return { ...DEFAULT_SETTINGS };
  return {
    minTips: row.minTips,
    minTotalMinor: Number(row.minTotalMinor),
    windowDays: row.windowDays,
  };
}

function checkedSettings(settings: ReferralSettings): ReferralSettings {
  const whole = (value: unknown, min: number, max: number) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max;
  if (
    !whole(settings?.minTips, 1, 50) ||
    !whole(settings?.minTotalMinor, 0, 100_000_000) ||
    !whole(settings?.windowDays, 1, 365)
  )
    throw new OperationError('INVALID_INPUT');
  return {
    minTips: settings.minTips,
    minTotalMinor: settings.minTotalMinor,
    windowDays: settings.windowDays,
  };
}

const rule = (s: ReferralSettings) =>
  `${s.minTips} tips, ${s.minTotalMinor} kobo, ${s.windowDays} days`;

/** Sets the qualifying rule. A change applies to referrals that have not qualified yet. */
export async function setReferralSettings(
  db: Database,
  input: {
    actorId: string;
    settings: ReferralSettings;
    reason: string;
    now?: Date;
  },
): Promise<ReferralSettings> {
  const settings = checkedSettings(input.settings);
  const reason = checkedReason(input.reason);
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      const before = await getReferralSettings(tx);
      await tx
        .insert(referralSettings)
        .values({
          id: 1,
          minTips: settings.minTips,
          minTotalMinor: BigInt(settings.minTotalMinor),
          windowDays: settings.windowDays,
          updatedAt: now,
          updatedBy: input.actorId,
        })
        .onConflictDoUpdate({
          target: referralSettings.id,
          set: {
            minTips: settings.minTips,
            minTotalMinor: BigInt(settings.minTotalMinor),
            windowDays: settings.windowDays,
            updatedAt: now,
            updatedBy: input.actorId,
          },
        });
      await recordAudit(tx, {
        staffUserId: input.actorId,
        action: 'referral.settings_changed',
        permission: PERMISSION,
        subjectType: 'referral_settings',
        subjectId: '1',
        reason: `${reason} (Was ${rule(before)}; now ${rule(settings)})`,
        now,
      });
      return settings;
    }),
  );
}
