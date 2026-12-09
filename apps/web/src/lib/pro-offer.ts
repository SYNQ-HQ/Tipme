import type { MyPro } from '@tipme/contracts';

/**
 * Whether Settings offers a month of Pro for sale: billing is on, the server sent a price, the next
 * month isn't already paid, and the team hasn't turned Pro on (UI-13). A paid month runs beside a
 * staff grant and adds nothing while the grant lasts; once the grant ends, buying is offered again.
 */
export function offersProPurchase(
  pro: Pick<MyPro, 'billingOn' | 'price' | 'next' | 'source'> | null,
): boolean {
  return (
    Boolean(pro?.billingOn && pro.price) &&
    !pro?.next &&
    pro?.source !== 'staff'
  );
}
