import { and, eq, gt, isNotNull, isNull, or } from 'drizzle-orm';
import type { MailSealing } from './mail-queue.js';
import type { Tx } from '../client.js';
import {
  apiKeys,
  oauthApps,
  oauthGrants,
  webhookEndpoints,
} from '../schema.js';
import { lockAccountKeys } from './api-keys.js';
import { recordAudit } from './audit.js';
import { lockOwner } from './oauth-apps.js';
import { revokeGrantsIn } from './oauth-grants.js';
import { withAuditChange } from './staff.js';
import {
  failPending,
  lockAccountWebhooks,
  setAppWebhookEndpoint,
} from './webhooks.js';

/*
 * A recovery signs out every device, but what a developer sets up needs no sign-in afterwards: whoever
 * had the account could go on using it. So finishing a recovery stops all of it that is live (owner,
 * 29 Dec 2026): keys, webhooks, the apps connected to the account, and the secrets and webhooks of the
 * apps it built. Test ones stay on: they reach no real money or tip. An app's secret serves both.
 */

export interface SwitchedOff {
  keys: number;
  webhooks: number;
  /** Other people's apps (or their own) that could reach this account. */
  connections: number;
  /** Apps this account built, whose secret stopped or whose live webhook was removed. */
  appSecrets: number;
  appWebhooks: number;
}

/**
 * Taken before the account's row is locked: making a key, a webhook or an app takes these and then the
 * row, and ending a connection holds it while it writes a row that points at the account.
 */
export async function lockDeveloperAccess(
  tx: Tx,
  userId: string,
): Promise<void> {
  await lockAccountKeys(tx, userId);
  await lockAccountWebhooks(tx, userId, 'live');
  await lockOwner(tx, userId);
  await tx
    .select({ id: oauthApps.id })
    .from(oauthApps)
    .where(eq(oauthApps.ownerUserId, userId))
    .orderBy(oauthApps.id)
    .for('no key update');
  await tx
    .select({ id: oauthGrants.id })
    .from(oauthGrants)
    .where(eq(oauthGrants.userId, userId))
    .orderBy(oauthGrants.id)
    .for('no key update');
}

export async function switchOffLiveDeveloperAccess(
  tx: Tx,
  sealing: MailSealing,
  userId: string,
  now: Date,
): Promise<SwitchedOff | null> {
  const keys = await tx
    .update(apiKeys)
    .set({ revokedAt: now, revokedReason: 'recovered', revokedBy: null })
    .where(
      and(
        eq(apiKeys.userId, userId),
        eq(apiKeys.mode, 'live'),
        isNull(apiKeys.revokedAt),
        or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now)),
      ),
    )
    .returning({ id: apiKeys.id });
  const webhooks = await tx
    .update(webhookEndpoints)
    .set({
      enabled: false,
      disabledReason: 'recovered',
      disabledAt: now,
      failingSince: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(webhookEndpoints.userId, userId),
        eq(webhookEndpoints.mode, 'live'),
        eq(webhookEndpoints.enabled, true),
        isNull(webhookEndpoints.deletedAt),
        isNull(webhookEndpoints.appId),
      ),
    )
    .returning({ id: webhookEndpoints.id });
  for (const { id } of webhooks) await failPending(tx, id);

  const live = and(
    eq(oauthGrants.userId, userId),
    eq(oauthGrants.mode, 'live'),
  );
  // `user`, as when they press Disconnect: an app is not told that the account was recovered.
  const connections = await revokeGrantsIn(tx, {
    where: live,
    reason: 'user',
    now,
  });
  // One a suspension cut would come back if the app is restored: removed for good.
  await tx
    .update(oauthGrants)
    .set({ hiddenAt: now })
    .where(
      and(
        live,
        eq(oauthGrants.revokedReason, 'suspended'),
        isNull(oauthGrants.hiddenAt),
      ),
    );

  const secrets = await tx
    .update(oauthApps)
    .set({
      clientSecretHash: null,
      clientSecretLast4: null,
      clientSecretMadeAt: null,
      previousSecretHash: null,
      previousSecretUntil: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(oauthApps.ownerUserId, userId),
        isNull(oauthApps.deletedAt),
        isNotNull(oauthApps.clientSecretHash),
      ),
    )
    .returning({ id: oauthApps.id });
  // An app's webhook has no "off": it is removed, and adding one takes the emailed code again.
  const appHooks = await tx
    .select({ appUuid: webhookEndpoints.appId })
    .from(webhookEndpoints)
    .innerJoin(oauthApps, eq(oauthApps.id, webhookEndpoints.appId))
    .where(
      and(
        eq(oauthApps.ownerUserId, userId),
        isNull(oauthApps.deletedAt),
        eq(webhookEndpoints.mode, 'live'),
        isNull(webhookEndpoints.deletedAt),
      ),
    );
  for (const { appUuid } of appHooks)
    await setAppWebhookEndpoint(tx, sealing, {
      appUuid: appUuid!,
      ownerUserId: userId,
      mode: 'live',
      url: null,
      now,
    });

  const off = {
    keys: keys.length,
    webhooks: webhooks.length,
    connections,
    appSecrets: secrets.length,
    appWebhooks: appHooks.length,
  };
  if (!Object.values(off).some(Boolean)) return null;
  await recordAudit(tx, {
    staffUserId: null,
    action: 'account.recovery_developer_off',
    subjectType: 'user',
    subjectId: userId,
    reason: withAuditChange('Account recovered', off),
    now,
  });
  return off;
}
