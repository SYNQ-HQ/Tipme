import type { MyPro } from '@tipme/contracts';
import { paidInStore } from './pro-store.ts';

/**
 * Whether Settings offers a month of Pro for sale: billing is on, the server sent a price, the next
 * month isn't already paid, and the team hasn't turned Pro on (UI-13). A paid month runs beside a
 * staff grant and adds nothing while the grant lasts; once the grant ends, buying is offered again.
 * A month the phone's store sold renews there, and the server refuses a second one here.
 */
export function offersProPurchase(
  pro:
    | (Pick<MyPro, 'billingOn' | 'price' | 'next' | 'source'> &
        Partial<Pick<MyPro, 'current'>>)
    | null,
): boolean {
  return (
    Boolean(pro?.billingOn && pro.price) &&
    !pro?.next &&
    pro?.source !== 'staff' &&
    !paidInStore(pro?.current)
  );
}
