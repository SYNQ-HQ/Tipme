import { COLLECT_COPY } from '@tipme/contracts/copy';
import { lagosDayWords } from '@tipme/domain';
import type {
  BachsPaymentAccountStatus,
  CollectStatusView,
  MyProfile,
  RecoveryEmailStatus,
} from '@tipme/contracts';

export type AttentionItem = {
  id:
    | 'verify_email'
    | 'set_up_payments'
    | 'finish_payments'
    | 'payments_checking'
    | 'page_offline'
    | 'add_bank'
    | 'add_recovery_email'
    // Owner, 18 Dec 2026: You collect sign-ups paused, so an undecided page can't take tips yet.
    | 'tips_start_soon';
  title: string;
  body: string;
  /** The one step that fixes it; absent while TipMe is the one checking. */
  action?: { href: string; label: string };
  /** The dashboard tab that leads to the fix, marked so it is noticed from any page. */
  navHref: string;
  /**
   * The add-bank to-do while the You collect page has paused tips (S4): it stops tips, so it leads
   * the list and shows above every page but Home, whose paused warning carries it.
   */
  paused?: true;
};

const SETTINGS = '/dashboard/settings';
const HOME = '/dashboard';

// The provider's name for a bank account still due. Recipients add it on the Get paid card, where
// it takes an email code, so it is never sent to the hosted page and never shown as this word.
const BANK_ACCOUNT_REQUIREMENT = 'payout_destination';

export const needsBankAccount = (requirementsDue: readonly string[]) =>
  requirementsDue.includes(BANK_ACCOUNT_REQUIREMENT);

/** What the payment account's own setup still wants, without the bank account. */
export const onboardingRequirements = (requirementsDue: readonly string[]) =>
  requirementsDue.filter((item) => item !== BANK_ACCOUNT_REQUIREMENT);

const REQUIREMENT_WORDS: readonly (readonly [RegExp, string])[] = [
  // First: a business has a name and an address too, and they aren't the person's.
  [/business|company/i, 'business details'],
  [/id_number|national_id|\bnin\b|\bbvn\b/i, 'your ID number'],
  [/document|verification|selfie/i, 'your ID document'],
  [/dob|birth/i, 'your date of birth'],
  [/name/i, 'your name'],
  [/address/i, 'your address'],
  [/phone/i, 'your phone number'],
  [/email/i, 'your email'],
  [/tos|terms|agreement/i, 'accepting the terms'],
];

/** What setup still wants, in words: the provider's field names are never shown. */
export const requirementWords = (requirementsDue: readonly string[]) => [
  ...new Set(
    onboardingRequirements(requirementsDue).map(
      (item) =>
        REQUIREMENT_WORDS.find(([pattern]) => pattern.test(item))?.[1] ??
        'other details',
    ),
  ),
];

const ADD_BANK_BODY =
  'Add the bank account you want your tips paid to, so you can withdraw as soon as they arrive.';

/** The paused page's to-do (S4; fix round 1: the same one line as its banner, notice and email). */
const PAUSED_BANK_BODY = COLLECT_COPY.pausedRecipient;
const WITHDRAW = '/dashboard/withdraw';

/**
 * The to-do's words: with the date the page pauses once a tip is held (the same date, in the same
 * words, as the last reminder: the Lagos calendar day), else the usual ones.
 */
function addBankBody(pausesOn: string | null): string {
  const date = pausesOn ? new Date(pausesOn) : null;
  return date && !Number.isNaN(date.getTime())
    ? COLLECT_COPY.reminderLast(lagosDayWords(date))
    : ADD_BANK_BODY;
}

/**
 * Everything that stops the owner earning, most urgent first, in their words. Owners otherwise
 * find out only when a supporter is turned away ("Not sent yet"), which they never see.
 */
export function ownerAttention({
  profile,
  payments,
  needsRecoveryEmail = false,
  visitsToday,
  collect = false,
  bankSaved = null,
  collectPaused = false,
  pausesOn = null,
  tipsStartSoon = false,
}: {
  profile: Pick<MyProfile, 'emailVerified' | 'pageState' | 'suspended'>;
  payments: Pick<
    BachsPaymentAccountStatus,
    'enabled' | 'status' | 'chargesEnabled' | 'requirementsDue'
  > | null;
  needsRecoveryEmail?: boolean;
  /** Sessions that opened the page today; null while analytics are off. */
  visitsToday?: number | null;
  /**
   * You collect (spec §2.1): true for a recipient on it, whose tips TipMe takes, so there is no
   * payment account to set up; null while that is not known yet (or its read failed), so a collect
   * recipient is never told to set one up meanwhile. False (or left out) for everyone else.
   */
  collect?: boolean | null;
  /**
   * For a You collect recipient: whether a bank is saved (collectBankSaved). Null while that read
   * is loading or failed, and for everyone else: the to-do shows only on a known false.
   */
  bankSaved?: boolean | null;
  /**
   * The collect page has paused tips (S4): the add-bank to-do then says so and leads the list.
   */
  collectPaused?: boolean;
  /**
   * When the page will pause new tips if no bank is added (`pauseOn` of `GET /v1/me/collect`, an
   * instant): set from the first held tip, null before. The to-do then says the date.
   */
  pausesOn?: string | null;
  /**
   * Owner, 18 Dec 2026 ("they should start from you collect"): You collect sign-ups are paused, so
   * this undecided page, shown You collect, can't take tips yet (`tipsStartSoon` of
   * `GET /v1/me/payment-account`). Said plainly, on Home.
   */
  tipsStartSoon?: boolean;
}): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (collect === true && tipsStartSoon)
    items.push({
      id: 'tips_start_soon',
      title: 'Tips start soon',
      body: 'Supporters can’t tip you yet. You can add your bank account now, so you’re ready when tips start.',
      navHref: HOME,
    });
  // S4: a paused page takes no tips until the bank is added, so that is the most urgent thing.
  const needsBank = collect === true && bankSaved === false;
  if (needsBank && collectPaused)
    items.push({
      id: 'add_bank',
      title: 'Add your bank account',
      body: PAUSED_BANK_BODY,
      action: { href: WITHDRAW, label: 'Add bank account' },
      // Fix round 1: the dot marks where the fix happens, Withdraw (the one place to add a bank).
      navHref: WITHDRAW,
      paused: true,
    });
  // A real number makes it concrete: people came, and couldn't tip. Otherwise the usual words
  // (no visits, or analytics off: never a misleading zero). Wording from PR #31.
  const cantTip = (usual: string, detail: string) =>
    visitsToday && visitsToday > 0
      ? `Your page was opened ${visitsToday === 1 ? 'once' : `${visitsToday} times`} today, but nobody could tip you yet. ${detail}`
      : usual;
  // Without a payment provider that needs setup (test payments), or when the account could
  // not be read, there is nothing true to say about payments.
  if (payments?.enabled && collect === false) {
    const { status } = payments;
    if (status === 'CREATING' || status === 'UNKNOWN')
      items.push({
        id: 'payments_checking',
        title: 'We’re checking your payment account',
        body: cantTip(
          'Supporters can’t tip you until it’s confirmed. TipMe will check it for you, so there’s no need to start again.',
          'TipMe is checking your payment account, so there’s no need to start again.',
        ),
        navHref: SETTINGS,
      });
    else if (status === null || status === 'FAILED')
      items.push(
        profile.emailVerified
          ? {
              id: 'set_up_payments',
              // G2 #4: each payment reminder is named after the Getting paid step it opens.
              title: 'Set up your payment account',
              body: cantTip(
                'Supporters can’t tip you until this is done. It takes a few minutes.',
                'It takes a few minutes to set up.',
              ),
              action: {
                href: `${SETTINGS}#payments`,
                label: 'Set up payments',
              },
              navHref: SETTINGS,
            }
          : {
              id: 'verify_email',
              title: 'Confirm your email to set up payments',
              body: cantTip(
                'Supporters can’t tip you until payments are set up, and that starts with a confirmed email.',
                'Setting up payments starts with a confirmed email.',
              ),
              action: { href: `${SETTINGS}#contact`, label: 'Confirm email' },
              navHref: SETTINGS,
            },
      );
    else if (!(status === 'ACTIVE' && payments.chargesEnabled)) {
      const left = onboardingRequirements(payments.requirementsDue).length;
      const onlyBank = left === 0 && needsBankAccount(payments.requirementsDue);
      items.push({
        id: 'finish_payments',
        // Step 3's name, or step 2's when only the bank is left (it opens the bank card).
        title: onlyBank ? 'Add your bank account' : 'Confirm who you are',
        body:
          left > 0
            ? cantTip(
                `Supporters can’t tip you yet. Your payment account needs ${left} more ${left === 1 ? 'detail' : 'details'}.`,
                `Your payment account needs ${left} more ${left === 1 ? 'detail' : 'details'}.`,
              )
            : needsBankAccount(payments.requirementsDue)
              ? 'Your payment account still needs the bank account you want to be paid to.'
              : cantTip(
                  'Supporters can’t tip you until your payment account is complete.',
                  'Your payment account isn’t complete yet.',
                ),
        action: onlyBank
          ? { href: `${SETTINGS}#get-paid`, label: 'Add bank account' }
          : { href: `${SETTINGS}#payments`, label: 'Continue setup' },
        navHref: SETTINGS,
      });
    }
  }
  if (profile.pageState === 'not_live' && !profile.suspended)
    items.push({
      id: 'page_offline',
      title: 'Your page is offline',
      body: 'Supporters can’t find you or tip you until you make it live.',
      action: { href: `${SETTINGS}#page`, label: 'Make my page live' },
      navHref: SETTINGS,
    });
  // A missing bank doesn't stop tips (an offline page does), so it comes after the page.
  if (needsBank && !collectPaused)
    items.push({
      id: 'add_bank',
      title: 'Add your bank account',
      body: addBankBody(pausesOn),
      action: { href: '/dashboard/withdraw', label: 'Add bank account' },
      navHref: SETTINGS,
    });
  // Last: it protects the account, but nothing is stopping tips.
  if (needsRecoveryEmail)
    items.push({
      id: 'add_recovery_email',
      title: 'Add a recovery email',
      body: 'So you can get back in if you lose access to your email.',
      action: { href: `${SETTINGS}#recovery`, label: 'Add recovery email' },
      navHref: SETTINGS,
    });
  return items;
}

/** Whether this notice is about taking payments, not the page or the account. */
export const isPaymentAttention = (item: AttentionItem) =>
  item.id !== 'page_offline' &&
  // A missing bank doesn't stop tips, so it never holds back "your page is ready", unless the page
  // has paused tips for it (S4).
  (item.id !== 'add_bank' || item.paused === true) &&
  item.id !== 'add_recovery_email';

/**
 * Whether a You collect recipient has a bank saved, from `GET /v1/me/collect`: the same test as
 * Home's passive "You can take tips now" line (no bank and not verified), so the two never
 * disagree. A bank still being checked counts as saved.
 */
export const collectBankSaved = (
  collect: Pick<CollectStatusView, 'bank' | 'verified'>,
): boolean => collect.verified || collect.bank !== null;

/** The move to You collect (batch 50), and the steps of the older account it replaces. */
const COLLECTING = '/dashboard/collecting';
const OLDER_ACCOUNT: ReadonlySet<AttentionItem['id']> = new Set([
  'set_up_payments',
  'finish_payments',
  'payments_checking',
]);

/**
 * The reminders the shell shows above this page (WithdrawRedesign, "What changes"). The
 * recovery-email one shows on Home and Settings only: it protects the account, but nothing is
 * stopping tips. On Settings it leads the page; on Home, Home draws it under the balance
 * (homeReminders, UI-08), so the greeting and balance come first. Every other item stops the owner
 * earning, so it shows above every page. The nav dots keep the full list.
 */
export function attentionHere(
  items: AttentionItem[] | null,
  pathname: string,
): AttentionItem[] | null {
  if (items === null) return null;
  const settings = pathname === SETTINGS || pathname.startsWith(`${SETTINGS}/`);
  // The bank to-do is Home's alone: Settings has the Get paid card itself, and nothing else stops
  // for it. Paused (S4), it stops tips, so it shows above every page but Home and Withdraw, whose
  // paused warnings carry the same words (one prompt).
  const rest = items.filter(
    (item) =>
      !(pathname === COLLECTING && OLDER_ACCOUNT.has(item.id)) &&
      item.id !== 'tips_start_soon' &&
      (item.id !== 'add_bank' ||
        (item.paused === true && pathname !== HOME && pathname !== WITHDRAW)),
  );
  return settings
    ? rest
    : rest.filter((item) => item.id !== 'add_recovery_email');
}

/**
 * What Home shows under the balance: the reminders that stop nothing (UI-08), and "tips start
 * soon" (Home's alone). The paused add-bank to-do stops tips, and Home's paused warning carries it
 * already, so it is left out (S4).
 */
export const homeReminders = (items: AttentionItem[] | null): AttentionItem[] =>
  (items ?? []).filter(
    (item) =>
      item.id === 'tips_start_soon' ||
      (item.id === 'add_bank' && item.paused !== true) ||
      item.id === 'add_recovery_email',
  );

/** Nothing to ask for while a recent email change keeps it as it is: it can't be added yet. */
export const recoveryEmailWanted = (status: RecoveryEmailStatus) =>
  !status.confirmed && !status.changesFrom;

/** Fired after the recovery email changes, so the reminders update without navigating. */
export const RECOVERY_EMAIL_CHANGED = 'tipme:recovery-email-changed';

/** Fired after a You collect bank is added, so the to-do clears without navigating. */
export const COLLECT_BANK_CHANGED = 'tipme:collect-bank-changed';

/**
 * Whether the shell reads the You collect status on this page change: on Home and the welcome (its last
 * step asks for the bank account), as Home read it before it was shared. GET /v1/me/collect is rate-limited per person (bank_read, 30 a minute,
 * shared with the payout-bank reads), so no other page reads it for the shell: Withdraw and
 * Settings already read it themselves. A read that failed is tried again on the next Home visit.
 */
export const shouldReadCollect = ({
  pathname,
}: {
  pathname: string;
}): boolean => pathname === '/dashboard' || pathname === '/dashboard/welcome';
