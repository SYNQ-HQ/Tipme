import { GIVING_COPY, WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';

/**
 * The one next step a notification leads to, by its kind; null when it asks nothing of the person.
 * Its title and body are stored with it (a refused bank's from COLLECT_BANK_NAME_NOTICES), so only
 * the link is chosen here.
 */
export function notificationLink(
  kind: string,
  givingOrganisationId: string | null = null,
): { href: string; label: string } | null {
  switch (kind) {
    // A business invitation is answered on the Work page.
    case 'business_invitation':
      return { href: '/dashboard/work', label: 'See the invitation' };
    // Bank-name check (spec 2026-12-09 BC-9): staff refused the bank, so they add one in their name.
    case 'collect_bank_refused':
      return {
        href: '/dashboard/settings#get-paid',
        label: WITHDRAW_SPLIT_COPY.bankLink,
      };
    // Giving: the notice names the organisation, so the link opens that organisation's tab.
    case 'giving_verified':
      return givingOrganisationId
        ? {
            href: `/dashboard/giving?org=${encodeURIComponent(givingOrganisationId)}`,
            label: GIVING_COPY.notices.verifiedLink,
          }
        : null;
    case 'giving_more_needed':
      return givingOrganisationId
        ? {
            href: `/dashboard/giving?org=${encodeURIComponent(givingOrganisationId)}#verification`,
            label: GIVING_COPY.notices.moreLink,
          }
        : null;
    default:
      return null;
  }
}
