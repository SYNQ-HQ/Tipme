import type { MyPro } from '@tipme/contracts';
import { PRO_GRACE_DAYS } from '@tipme/domain';
import { dateOf } from '@/lib/lagos-time';
import { paidInStore } from '@/lib/pro-store';
import { onProWords } from '@/lib/redesign-pro';
import { PHONE_STORE } from './shop';

/**
 * Where the website's words ask for a payment made there, the app says only what is so: a store's rules
 * let an app sell its own way and no other (ADR-0019).
 */
export function planWords(
  pro: MyPro,
  options: { grace: boolean; price: string | null },
): { title: string; body: string } {
  const { current, next, source, autoRenew } = pro;
  const words = onProWords(pro, { ...options, phone: PHONE_STORE });
  if (!current || next || source === 'staff' || paidInStore(current))
    return words;
  if (options.grace)
    return {
      ...words,
      body: `You still have Pro until ${dateOf(current.graceEndsAt)}. Then your page goes back to Free. Nothing is deleted.`,
    };
  return autoRenew.on
    ? words
    : {
        ...words,
        body: `It doesn’t renew by itself. After that you have ${PRO_GRACE_DAYS} more days of Pro, and then your page goes back to Free.`,
      };
}

export const IF_YOU_STOP =
  'You keep Pro to the end of the month you paid for. Then your page goes back to Free by itself. Nothing is deleted.';
