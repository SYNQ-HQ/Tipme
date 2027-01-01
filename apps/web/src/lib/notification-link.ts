import {
  GIVING_COPY,
  GIVING_ROUTE_COPY,
  GIVING_SETTLEMENT_COPY,
  REFERRAL_NOTICE_COPY,
  REFERRAL_NOTIFICATION_KINDS,
} from '@tipme/contracts/copy';
import {
  notificationKindIsTipInvite,
  TIP_INVITE_NOTICE,
} from '@tipme/contracts/tip-invite';

const REFERRAL_KINDS: readonly string[] = REFERRAL_NOTIFICATION_KINDS;

/**
 * The one next step a notification leads to, by its kind; null when it asks nothing of the person.
 * Its title and body are stored with it (a refused bank's from COLLECT_BANK_NAME_NOTICES), so only
 * the link is chosen here.
 */
export function notificationLink(
  kind: string,
  givingOrganisationId: string | null = null,
  businessId: string | null = null,
): { href: string; label: string } | null {
  // Every referral notice leads to the Referrals page.
  if (REFERRAL_KINDS.includes(kind))
    return {
      href: '/dashboard/referrals',
      label: REFERRAL_NOTICE_COPY.seeReferrals,
    };
  // Someone they invited has a page now: their invites, where the tip starts.
  if (notificationKindIsTipInvite(kind))
    return { href: '/invite', label: TIP_INVITE_NOTICE.see };
  switch (kind) {
    // A business invitation is answered on the Work page.
    case 'business_invitation':
      return { href: '/dashboard/work', label: 'See the invitation' };
    // Business Pro ends soon, was refused or has ended: that business's Plan screen.
    case 'business_pro_ending':
    case 'business_pro_renewal_failed':
    case 'business_pro_ended':
      return businessId
        ? {
            href: `/dashboard/business?business=${encodeURIComponent(businessId)}#plan`,
            label: 'See the plan',
          }
        : null;
    // Staff decided the name check on a business's bank (27 Dec 2026): that business's bank account.
    case 'business_bank_approved':
    case 'business_bank_refused':
      return businessId
        ? {
            href: `/dashboard/business?business=${encodeURIComponent(businessId)}#business-bank`,
            label: 'See the bank account',
          }
        : null;
    // Staff decided the business's new name (ADR-0030): its details, where the name is.
    case 'business_name_approved':
    case 'business_name_refused':
      return businessId
        ? {
            href: `/dashboard/business?business=${encodeURIComponent(businessId)}#details`,
            label:
              kind === 'business_name_approved'
                ? 'See your business'
                : 'Try another name',
          }
        : null;
    // Bank-name check (spec 2026-12-09 BC-9): staff refused the bank, so they add one in their name.
    // A You collect recipient adds a bank on Withdraw, the one place (owner, 17 Dec 2026).
    case 'collect_bank_refused':
    // S4: a You collect page has paused tips until the bank is added.
    case 'collect_page_paused':
      return { href: '/dashboard/withdraw', label: 'Add bank account' };
    // Partner event gaps (spec 2026-12-11): the partner rejected the bank, so they add another.
    case 'payout_bank_rejected':
      return {
        href: '/dashboard/settings#get-paid',
        label: 'Add bank account',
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
    // Giving phase 2, slice 2: the route notices lead to How gifts reach you.
    case 'giving_route_switched':
    case 'giving_direct_account_ready':
    case 'giving_direct_account_action_needed':
      return givingOrganisationId
        ? {
            href: `/dashboard/giving?org=${encodeURIComponent(givingOrganisationId)}#route`,
            label: GIVING_ROUTE_COPY.dashboard.title,
          }
        : null;
    // Giving settlement: staff decided the bank's name check, so the owner opens the bank section.
    case 'giving_bank_approved':
    case 'giving_bank_refused':
      return givingOrganisationId
        ? {
            href: `/dashboard/giving?org=${encodeURIComponent(givingOrganisationId)}#bank`,
            label: GIVING_SETTLEMENT_COPY.bankLink,
          }
        : null;
    // Giving settlement: a withdrawal's outcome leads to that organisation's settlement page.
    case 'giving_withdrawal_paid':
    case 'giving_withdrawal_failed':
      return givingOrganisationId
        ? {
            href: `/dashboard/giving/settlement?org=${encodeURIComponent(givingOrganisationId)}`,
            label: GIVING_SETTLEMENT_COPY.settlementLink,
          }
        : null;
    default:
      return null;
  }
}
