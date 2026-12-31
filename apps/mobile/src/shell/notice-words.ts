import type { NotificationView } from '@tipme/contracts';
import { lagosDate } from '@/lib/poster-reports';

/** The app sells no plan for a business (ADR-0019), so a notice about one says what happened and no more. */
export const withoutSelling = (kind: string, body: string): string =>
  kind.startsWith('business_pro_') ? body.replace(/ Renew [^.]*\./, '') : body;

/** Written "₦4,850", or "NGN 4,850.00" by an older server. */
const TIP = /^(?:₦|NGN )([\d,]+)(\.\d\d)? from (.+)$/s;

/** What the iPhone's list says of one notice: who tipped, with the amount apart; a milestone without a shout. */
export function noticeWords({
  kind,
  title,
  body,
}: Pick<NotificationView, 'kind' | 'title' | 'body'>): {
  title: string;
  small: string | null;
  value: string | null;
} {
  const tip = kind === 'tip' ? TIP.exec(body) : null;
  if (tip) {
    const kobo = tip[2] && tip[2] !== '.00' ? tip[2] : '';
    return {
      title: `${tip[3]} tipped you`,
      small: null,
      value: `₦${tip[1]}${kobo}`,
    };
  }
  if (kind === 'moment') {
    // What can be done with it is on Home, where it is offered.
    const [first = title, ...rest] = title.split('! ');
    return { title: first, small: rest.join('. ') || null, value: null };
  }
  return { title, small: withoutSelling(kind, body), value: null };
}

/** Whether it came today, on Lagos time. */
export const sinceMidnight = (iso: string, now: number): boolean =>
  lagosDate(iso) === lagosDate(new Date(now).toISOString());
