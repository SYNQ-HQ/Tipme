'use client';
import type {
  BusinessPro,
  BusinessProAutoRenew,
  ProPurchase,
} from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
import { purchaseMemory, startPurchase, type StartResult } from '@/lib/pro-buy';

/**
 * Business Pro in the browser (owner, 22 Dec 2026). As personal Pro (lib/pro-buy.ts): the server owns
 * the price, every status and the plan; a return from the checkout proves nothing.
 */

const pro = (businessId: string) =>
  `/v1/me/businesses/${encodeURIComponent(businessId)}/pro`;

/** The Business page, on this business. */
export const businessHref = (businessId: string) =>
  `/dashboard/business?business=${encodeURIComponent(businessId)}`;

/** The Plan screen's place on the Business page, where the checkout returns. */
export const PLAN_HASH = '#plan';

export const ASK_FOR_BUSINESS_PRO =
  'mailto:support@usetipme.xyz?subject=TipMe%20Business%20Pro';

export const loadBusinessPro = (businessId: string) =>
  apiFetch<BusinessPro>(pro(businessId));

export const readBusinessPurchase = (businessId: string, purchaseId: string) =>
  apiFetch<ProPurchase>(
    `${pro(businessId)}/purchases/${encodeURIComponent(purchaseId)}`,
  );

/** The purchase this tab sent to the checkout for this business. */
export const businessPurchaseMemory = (businessId: string) =>
  purchaseMemory(`tipme:business-pro-purchase:${businessId}`);

/** Opens a month at the price the owner saw and goes to the checkout. */
export const startBusinessPurchase = (
  businessId: string,
  expectedAmountMinor: string,
  options: { autoRenew: boolean },
): Promise<StartResult> =>
  startPurchase(expectedAmountMinor, options, {
    name: 'Business Pro',
    purchasesPath: `${pro(businessId)}/purchases`,
    readOpen: async () => {
      const now = await loadBusinessPro(businessId);
      const open = now.ok ? now.data.openPurchase : null;
      // Another owner's payment is continued only if it does what was ticked here: one that turns
      // auto-renew on isn't joined unasked, nor a one-month one by someone who asked to renew.
      return open && Boolean(open.startsAutoRenew) === options.autoRenew
        ? open
        : null;
    },
    remember: businessPurchaseMemory(businessId).remember,
  });

export const turnOffBusinessAutoRenew = (businessId: string) =>
  apiFetch<BusinessProAutoRenew>(`${pro(businessId)}/auto-renew/off`, {
    method: 'POST',
  });
