import { connectionErrors } from '../client.js';
export type OperationErrorCode =
  | 'PROFILE_NOT_FOUND'
  // Page Studio.
  | 'STUDIO_DRAFT_STALE'
  | 'STUDIO_DRAFT_INVALID'
  | 'STUDIO_PRO_REQUIRED'
  | 'STUDIO_IMAGE_LIMIT'
  | 'STUDIO_IMAGE_NOT_FOUND'
  | 'AMOUNT_OUT_OF_RANGE'
  | 'QUOTE_NOT_FOUND'
  | 'QUOTE_EXPIRED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'TIP_NOT_PAYABLE'
  | 'CURRENCY_MISMATCH'
  | 'PAYOUT_NOT_FOUND'
  | 'ATTEMPT_NOT_FOUND'
  | 'INVALID_INPUT'
  // Public API keys: the account holds as many live secret keys as its plan allows.
  | 'KEY_LIMIT_REACHED'
  // OAuth apps (public API step 8): over the plan's apps; not one of the caller's apps (or deleted);
  // an action the app's state doesn't allow (a suspended app's edit, a second review request).
  | 'APP_LIMIT_REACHED'
  | 'OAUTH_APP_NOT_FOUND'
  | 'OAUTH_APP_STATE'
  // App fees (step 9, review I-4): an app with App earnings, fees on their way or below zero.
  | 'OAUTH_APP_HAS_EARNINGS'
  // Closing an account: a Giving organisation the person owns has money in it, or on its way.
  | 'GIVING_ORG_HAS_MONEY'
  // The dashboard's key routes (step 6a): not one of the caller's working keys; a 24-hour roll while
  // another of that mode and kind runs; live keys held after an email change (`detail`: until when);
  // too many wrong live key codes.
  | 'API_KEY_NOT_FOUND'
  | 'API_KEY_ROLL_RUNNING'
  | 'LIVE_KEY_HELD'
  | 'CODE_LOCKED'
  | 'QUOTE_ALREADY_USED'
  | 'HANDLE_TAKEN'
  | 'HANDLE_CHANGE_PRO_REQUIRED'
  | 'HANDLE_CHANGE_LIMIT'
  | 'PRO_REQUIRED'
  | 'PRO_ALREADY_RENEWED'
  // Pro sold in the phone app (ADR-0019).
  | 'PRO_PAID_IN_STORE'
  | 'STORE_PURCHASE_NOT_FOUND'
  | 'STORE_PURCHASE_OTHER_ACCOUNT'
  | 'STORE_PURCHASE_PENDING'
  | 'STORE_PURCHASE_ENDED'
  | 'PLAN_FEES_CONFIRM_REQUIRED'
  | 'DEVELOPER_LIMITS_CONFIRM_REQUIRED'
  // App fees (public API step 9): see the contracts' error list.
  | 'APP_FEE_UNAVAILABLE'
  | 'APP_FEE_TOO_HIGH'
  | 'APP_FEE_CAP_NOT_SET'
  // Approved default 9: `developer_app_fees` on before the sandbox test is recorded as passed.
  | 'APP_FEE_SANDBOX_NOT_PASSED'
  // I-3 (owner, 21 Dec 2026, option 1): a fee saved on an app whose owner isn't on You collect.
  | 'APP_FEE_OWNER_NOT_COLLECT'
  // Tips from abroad (ADR-0018): see the contracts' error list.
  | 'DOLLAR_TIPS_CLOSED'
  | 'DOLLAR_TIPS_NOT_SET'
  | 'DOLLAR_EXCHANGE_NOT_READY'
  | 'FEE_WAIVER_CONFIRM_REQUIRED'
  | 'PRO_PRICE_NOT_SET'
  | 'PRO_PRICE_CHANGED'
  | 'PRO_PURCHASE_OPEN'
  | 'PRO_PAYMENT_IN_REVIEW'
  | 'PRO_CHECKOUT_UNAVAILABLE'
  | 'PRO_PURCHASE_NOT_FOUND'
  | 'PRO_BALANCE_REFUSED'
  | 'PRO_REFUND_REFUSED'
  | 'SWITCH_NOT_BUILT'
  | 'SWITCH_NEEDS_ANOTHER_ON'
  | 'SWITCH_NEEDED_BY_ANOTHER'
  | 'TIP_REFUND_REFUSED'
  | 'PRO_AUTO_RENEW_OFF'
  | 'PRO_AUTO_RENEW_NEEDS_EMAIL'
  | 'QR_DESIGN_PRO_REQUIRED'
  | 'COVER_DESIGN_PRO_REQUIRED'
  | 'THANKS_PRO_REQUIRED'
  | 'INVALID_THANKS_LINE'
  | 'SOCIAL_LINKS_PRO_REQUIRED'
  | 'SOCIAL_LINK_UNAVAILABLE'
  | 'INVALID_TIP_PRESETS'
  | 'INVALID_TIP_MINIMUM'
  | 'INVALID_TIP_START'
  | 'WITHDRAWAL_TOO_SMALL'
  | 'WITHDRAWAL_BELOW_FEE'
  // Ruling R6: who pays the transfer fee is not who the quote on screen showed.
  | 'WITHDRAWAL_FEE_CHANGED'
  | 'WITHDRAWAL_UNAVAILABLE'
  // You collect (Task 12): the page at its holding cap, and a new account's withdrawal limits.
  | 'PAGE_PAUSED'
  | 'WITHDRAWAL_FIRST_CAP'
  | 'WITHDRAWAL_DAILY_LIMIT'
  // A business past its day's withdrawal limit (28 Dec 2026); the limit is the detail.
  | 'BUSINESS_DAILY_LIMIT'
  // You collect (Task 13): a verified legal name changes only through support; support's change
  // needs one that is locked.
  | 'NAME_LOCKED'
  | 'NAME_NOT_LOCKED'
  | 'BANK_RECHECK_LATER'
  // You collect staff screens (Task 15).
  | 'COLLECT_ACTION_REFUSED'
  | 'COLLECT_EVIDENCE_LATE'
  | 'COLLECT_READ_BACK_UNCONFIRMED'
  | 'COLLECT_MOVE_HAS_TIPS'
  | 'COLLECT_MOVE_CANNOT_SEND'
  | 'COLLECT_MOVE_UNAVAILABLE'
  | 'COLLECT_MOVE_OFFERED'
  | 'COLLECT_MOVE_ENDED'
  | 'WITHDRAWALS_PAUSED'
  | 'WITHDRAWALS_SWITCHED_OFF'
  // The withdrawal PIN (ADR-0017). `detail`: the tries left (WRONG), or the ISO time the wait ends.
  | 'WITHDRAWAL_PIN_NOT_SET'
  | 'WITHDRAWAL_PIN_REQUIRED'
  | 'WITHDRAWAL_PIN_WRONG'
  | 'WITHDRAWAL_PIN_LOCKED'
  | 'WITHDRAWAL_PIN_WAIT'
  | 'WITHDRAWAL_PIN_TOO_EASY'
  | 'PAYOUT_SETUP_NEEDED'
  | 'PAYOUT_DESTINATION_NEEDED'
  | 'PAYOUT_DESTINATION_REFUSED'
  | 'BANK_CHANGE_HELD'
  | 'PAYOUT_PROVIDER_UNAVAILABLE'
  | 'ALREADY_HAS_PAGE'
  | 'HAS_BALANCE'
  | 'NO_PAGE'
  | 'INSUFFICIENT_BALANCE'
  | 'CODE_INVALID'
  | 'CODE_EXPIRED'
  // Inviting an owner (25 Dec 2026): no emailed code sent with it; too soon after the inviting
  // owner's sign-in email changed (`detail`: until when).
  | 'OWNER_INVITE_CODE_NEEDED'
  | 'OWNER_INVITE_HELD'
  | 'RECOVERY_EMAIL_HELD'
  | 'OWNER_INVITE_OPEN'
  | 'PHONE_TAKEN'
  | 'ENROLMENT_INVALID'
  | 'PAGE_SUSPENDED'
  | 'EMAIL_VERIFICATION_REQUIRED'
  | 'ISSUE_NOT_FOUND'
  | 'ISSUE_RESOLVED'
  | 'ISSUE_OUTCOME_REQUIRED'
  | 'ISSUE_PAYOUT_UNFINISHED'
  | 'MARKET_ENTRY_NOT_FOUND'
  | 'PERMISSION_NOT_HELD'
  | 'FRESH_CODE_REQUIRED'
  | 'STAFF_ADMIN_BUSY'
  | 'ISSUE_OWN_ALERT'
  | 'APPROVAL_NOT_FOUND'
  | 'APPROVAL_OWN_REQUEST'
  | 'APPROVAL_NOT_YOURS'
  | 'APPROVAL_SUBJECT'
  | 'APPROVAL_CLOSED'
  | 'APPROVAL_EXPIRED'
  | 'APPROVAL_ALREADY_PENDING'
  | 'RECOVERY_STAFF_ACCOUNT'
  | 'PAYOUT_CHANGED'
  | 'NO_CONFIRMED_TEST'
  | 'PROVIDER_NOT_ALLOWED'
  | 'PROVIDER_STATUS_UNKNOWN'
  | 'SELF_ACCESS_CHANGE'
  | 'ROLE_NOT_FOUND'
  | 'ROLE_NAME_TAKEN'
  | 'ROLE_IN_USE'
  | 'ROLE_PROTECTED'
  | 'STAFF_NOT_FOUND'
  | 'STAFF_PROTECTED'
  | 'STAFF_CHANGED'
  | 'LAST_OWNER'
  | 'ROLE_HAS_FORMER_HOLDERS'
  | 'STAFF_EMAIL_TAKEN'
  | 'STAFF_NO_EMAIL'
  | 'STAFF_EMAIL_LOCKED'
  | 'STAFF_PHONE_LOCKED'
  | 'STAFF_CANNOT_DELETE'
  | 'STAFF_ALREADY_ENROLLED'
  | 'USERNAME_BUILT_IN'
  | 'USERNAME_RESERVED'
  | 'USERNAME_HELD_BY_PAGE'
  | 'USERNAME_NOT_RESERVED'
  | 'TAKE_BACK_OPEN'
  | 'TAKE_BACK_NOT_FOUND'
  | 'TAKE_BACK_CLOSED'
  | 'USERNAME_IN_HOLD'
  | 'HANDOVER_LINK_NOT_FOUND'
  | 'HANDOVER_ACCOUNT_UNAVAILABLE'
  | 'CLAIM_LINK_INVALID'
  | 'HANDOVER_STAFF_ACCOUNT'
  | 'HANDOVER_ACCOUNT_CHANGED'
  // TipMe for businesses (PR B0). NOT_A_MANAGER and NO_MEMBERSHIP answer as "not found".
  | 'NOT_A_MANAGER'
  | 'NO_MEMBERSHIP'
  | 'BUSINESS_NOT_FOUND'
  | 'BUSINESS_SLUG_TAKEN'
  | 'LOCATION_SLUG_TAKEN'
  | 'SLUG_LOCKED'
  | 'BUSINESS_NAME_LOCKED'
  | 'BUSINESS_NAME_WAITING'
  | 'BUSINESS_NAME_LIMIT'
  // Invites to get a tip (28 Dec 2026): not theirs or unknown; already used, over or cancelled; their
  // own; ten waiting; no name to put on it; a paused or closed account.
  | 'TIP_INVITE_NOT_FOUND'
  | 'TIP_INVITE_CLOSED'
  | 'TIP_INVITE_OWN'
  | 'TIP_INVITES_FULL'
  | 'TIP_INVITE_NAME_NEEDED'
  | 'TIP_INVITES_NOT_ALLOWED'
  // TipMe Giving (Task 3). NOT_A_GIVING_ADMIN answers as GIVING_ORGANISATION_NOT_FOUND (404).
  | 'NOT_A_GIVING_ADMIN'
  | 'GIVING_ORGANISATION_NOT_FOUND'
  | 'GIVING_SLUG_TAKEN'
  | 'GIVING_SLUG_RESERVED'
  | 'GIVING_SLUG_LOCKED'
  | 'GIVING_NAME_LOCKED'
  | 'GIVING_TYPE_LOCKED'
  | 'GIVING_QUICK_PICK_TOO_SMALL'
  // Task 4: admins and invitations. GIVING_BRANCH_UNAVAILABLE answers 400 on `branchId`.
  | 'GIVING_ADMIN_LIMIT'
  | 'GIVING_PRO_REQUIRED'
  | 'GIVING_OWNER_REQUIRED'
  | 'GIVING_ORGANISATION_SUSPENDED'
  | 'GIVING_BRANCH_UNAVAILABLE'
  // Task 5: verification and staff review. GIVING_DETAILS_MISSING answers 400 on the fields.
  | 'GIVING_DOCUMENTS_MISSING'
  | 'GIVING_DETAILS_MISSING'
  | 'GIVING_DOCUMENT_LIMIT'
  | 'GIVING_DOCUMENT_NOT_FOUND'
  | 'GIVING_VERIFICATION_CLOSED'
  | 'GIVING_NOT_WAITING'
  | 'GIVING_NOT_VERIFIED'
  // Task 6: categories.
  | 'GIVING_CATEGORY_LIMIT'
  | 'GIVING_CATEGORY_HAS_GIFTS'
  | 'GIVING_CATEGORY_NOT_FOUND'
  // Task 7: branches.
  | 'GIVING_BRANCH_NOT_FOUND'
  // Task 13: Giving Pro has no price yet (O3).
  | 'GIVING_PRO_NOT_FOR_SALE'
  // Task 16: the largest gift staff set is under the platform minimum or not whole naira (400).
  | 'GIVING_MAX_GIFT_INVALID'
  // Task 18: starting a gift. The two *_NOT_ASKED answer 400 VALIDATION_FAILED on their field;
  // GIVING_COLLECTION_NOT_CHOSEN is 503 (no real money flow until O1).
  | 'GIVING_NOT_TAKING_GIFTS'
  // Live payments hold (spec 2026-12-14): a new attempt while held. A replay by its key still answers.
  | 'LIVE_PAYMENTS_HELD'
  | 'GIVING_AMOUNT_TOO_SMALL'
  | 'GIVING_AMOUNT_TOO_LARGE'
  | 'GIVING_NAME_NOT_ASKED'
  | 'GIVING_PURPOSE_NOT_ASKED'
  | 'GIVING_COLLECTION_NOT_CHOSEN'
  // Task 19: the summary's total is not the gift's price now (409, as WITHDRAWAL_FEE_CHANGED).
  | 'GIVING_TOTAL_CHANGED'
  // Giving slice 2
  | 'GIVING_ROUTE_UNCHANGED'
  | 'GIVING_ROUTE_UNAVAILABLE'
  | 'GIVING_ROUTE_NOT_READY'
  | 'GIVING_ROUTE_SWITCH_PENDING'
  | 'GIFT_NOT_FOUND'
  | 'GIFT_NOT_PAYABLE'
  | 'OWNER_REQUIRED'
  | 'INVITATION_INVALID'
  | 'INVITATIONS_BLOCKED'
  | 'INVITEE_UNAVAILABLE'
  | 'ALREADY_A_MEMBER'
  | 'MEMBER_NOT_TIPPABLE'
  | 'NOTE_NOT_OPEN'
  | 'NOTE_TEXT_REFUSED'
  | 'BUSINESS_LAST_OWNER'
  // An owner tried to end another owner's seat: TipMe staff do that (interim lock, 14 Nov 2026).
  | 'OWNER_REMOVAL_NEEDS_TIPME'
  | 'BUSINESS_NOT_VERIFIED'
  | 'BUSINESS_SUSPENDED'
  // Business Pro (plan Task A4).
  | 'BUSINESS_STAFF_LIMIT'
  // What Business Pro adds (ADR-0027).
  | 'BUSINESS_PRO_REQUIRED'
  | 'BUSINESS_LOCATION_LIMIT'
  // Business Free's limits after Business Pro: tips or a shift where they are paused; a choice of
  // who takes tips that can't be saved, too soon (`detail`: when), or for a business without one.
  | 'TIPS_PAUSED_HERE'
  | 'FREE_CHOICE_INVALID'
  | 'FREE_CHOICE_WAIT'
  | 'FREE_LIMITS_NOT_NEEDED'
  // Business release 2 (R2-0).
  | 'SHARE_NOT_ALLOWED'
  | 'SHARE_CHANGE_TOO_SOON'
  | 'SHARE_NOT_OPEN'
  | 'TEAM_NOBODY_ON_SHIFT'
  | 'CARD_NOT_FOUND'
  | 'BALANCE_BELOW_ZERO'
  // R2-A: nothing (more) of this tip's payment to take back, or a refund larger than what is left.
  | 'TIP_NOT_REVERSIBLE'
  // A release 1 path met a team tip or a business's row (see owner.ts personOf).
  | 'NOT_A_PERSON'
  // Changelog plan (PR 4): the admin approval flow.
  | 'APPROVAL_NO_APPROVER'
  | 'CHANGELOG_EDITED_ELSEWHERE'
  | 'CHANGELOG_TEXT_NOT_ALLOWED'
  | 'CHANGELOG_NOT_FOUND'
  // Staff announcements (14 Nov 2026).
  | 'ANNOUNCEMENT_NOT_FOUND'
  | 'ANNOUNCEMENT_EDITED_ELSEWHERE'
  | 'ANNOUNCEMENT_NOT_DRAFT'
  | 'ANNOUNCEMENT_NO_RECIPIENTS'
  | 'ANNOUNCEMENT_EMAIL_NOT_SET_UP'
  // Pro insights (11 Nov 2026).
  | 'CAMPAIGN_LIMIT'
  | 'CAMPAIGN_SLUG_TAKEN'
  | 'CAMPAIGN_SLUG_UNAVAILABLE'
  | 'CAMPAIGN_NOT_FOUND'
  | 'CAMPAIGN_PRO_REQUIRED'
  | 'CAMPAIGN_STOPPED'
  | 'CAMPAIGN_HEADLINE_NAME'
  | 'SUPPORT_TOO_MANY_OPEN'
  // Account reset (plan 2026-11-27, Task 2). The guard's refusals (§5.3), staff resetting their own
  // page, a bank save that met a confirmed reset, and a reset page not set up again yet (R13). It
  // also reuses HAS_BALANCE, PAGE_SUSPENDED, EMAIL_VERIFICATION_REQUIRED and PROFILE_NOT_FOUND.
  | 'PAYMENT_IN_PROGRESS'
  | 'PAYOUT_IN_PROGRESS'
  | 'SHARE_IN_PROGRESS'
  | 'PRO_PAYMENT_IN_PROGRESS'
  | 'WITHDRAWAL_HOLD'
  | 'PAYMENT_SETUP_IN_PROGRESS'
  | 'BANK_CHANGE_IN_PROGRESS'
  | 'RECOVERY_OPEN'
  | 'CANNOT_RESET_SELF'
  | 'ACCOUNT_CHANGED'
  | 'PAGE_NOT_SET_UP'
  // Referral links (staff): no verified account at that address, one BRM period open already, a
  // code that exists (even switched off), no open BRM period, and a referral, code or flag not found.
  | 'ACCOUNT_NOT_FOUND'
  | 'ALREADY_BRM'
  | 'BRM_ACCOUNT_NOT_FOUND'
  | 'CODE_TAKEN'
  | 'BRM_NOT_FOUND'
  | 'REFERRAL_NOT_FOUND'
  // Giving slice 3: an organisation's bank and withdrawals (the statuses are in api-exception.filter).
  | 'GIVING_BANK_NAME_MISMATCH'
  | 'GIVING_REGISTERED_NAME_MISSING'
  | 'GIVING_BANK_NEEDED'
  | 'GIVING_WITHDRAW_NOT_ALLOWED'
  | 'GIVING_SETTLEMENT_NOT_ALLOWED'
  // Developer webhooks (public API step 5; statuses in api-exception.filter).
  | 'WEBHOOK_ENDPOINT_NOT_FOUND'
  | 'WEBHOOK_ENDPOINT_LIMIT'
  | 'WEBHOOK_ENDPOINT_DISABLED'
  // "Send a test event" (step 6a) on a live endpoint.
  | 'WEBHOOK_TEST_ONLY'
  // The account's test events for the UTC day are used (step 6a).
  | 'WEBHOOK_TEST_LIMIT';

/**
 * Expected business outcomes callers map to responses; never carries request values. `detail` is
 * for a server operator's console (masked data only) and never reaches an API response.
 */
export class OperationError extends Error {
  override readonly name = 'OperationError';
  constructor(
    readonly code: OperationErrorCode,
    readonly detail?: string,
  ) {
    super(code);
  }
}

/**
 * Any unexpected database failure. Carries only the SQLSTATE: driver and ORM errors embed the
 * failed query's parameters (which can include payer messages), so they never travel upward.
 */
export class PersistenceError extends Error {
  override readonly name = 'PersistenceError';
  constructor(
    readonly sqlState: string | undefined,
    /** Why, in fixed words: never the driver's message, which can quote values. */
    readonly failure?: DatabaseFailure,
  ) {
    super(
      `Database operation failed${
        sqlState
          ? ` (SQLSTATE ${sqlState})`
          : failure
            ? ` (${failure.kind}${failure.errno ? ` ${failure.errno}` : ''})`
            : ''
      }`,
    );
  }
}

/**
 * What stopped a database call, safe to log and report. `pool_wait_timeout` is this process's own
 * pool being busy; `connect_timeout` is a slow or unreachable server; SQLSTATE 53300 is the server
 * refusing because it is full. They need different fixes, so a 503 must say which it was.
 */
export interface DatabaseFailure {
  kind:
    | 'sqlstate'
    | 'pool_wait_timeout'
    | 'connect_timeout'
    | 'connection_lost'
    | 'network'
    | 'unknown';
  sqlState?: string;
  errno?: string;
  /** The original error's class name, for `unknown`. */
  causeName?: string;
}

// pg and pg-pool throw these fixed strings without a code (checked against the installed versions).
const driverFailures: [RegExp, DatabaseFailure['kind']][] = [
  [/^timeout exceeded when trying to connect$/, 'pool_wait_timeout'],
  [/^Connection terminated due to connection timeout$/, 'connect_timeout'],
  [/^timeout expired$/, 'connect_timeout'],
  [/^Connection terminated/, 'connection_lost'],
  // What drizzle's rollback throws over the first error once the connection has gone.
  [/^Client has encountered a connection error/, 'connection_lost'],
  [/^Client was closed/, 'connection_lost'],
];

// Reaching the server can fail in these ways. ENOENT, EACCES and the like are local, never its.
const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'ETIMEDOUT',
  'EPIPE',
  'EHOSTUNREACH',
  'EHOSTDOWN',
  'ENETUNREACH',
  'ENETDOWN',
  'ENOTFOUND',
  'EAI_AGAIN',
]);

/** From the driver: a connection attempt, or a query drizzle wrapped. Not any fetch on the way. */
const cameThroughDatabase = (seen: unknown[]) =>
  seen.some(
    (error) =>
      (error as { constructor?: { name?: string } }).constructor?.name ===
        'DrizzleQueryError' ||
      (typeof error === 'object' &&
        error !== null &&
        connectionErrors.has(error)),
  );

/** Finds a recognised database failure on an error or its causes; null if there is none. */
export function databaseFailureOf(error: unknown): DatabaseFailure | null {
  const seen: unknown[] = [];
  for (let current: unknown = error, depth = 0; current && depth < 5; depth++) {
    seen.push(current);
    if (current instanceof PersistenceError) {
      if (current.failure) return current.failure;
      if (current.sqlState)
        return { kind: 'sqlstate', sqlState: current.sqlState };
    }
    const { code, message, cause } = current as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (typeof code === 'string') {
      if (isSqlState(code)) return { kind: 'sqlstate', sqlState: code };
      if (NETWORK_CODES.has(code) && cameThroughDatabase(seen))
        return { kind: 'network', errno: code };
    }
    if (typeof message === 'string')
      for (const [pattern, kind] of driverFailures)
        if (pattern.test(message)) return { kind };
    current = cause;
  }
  return null;
}

/** The database could not serve right now, and the same call can succeed later. */
export function isDatabaseAvailabilityFailure(error: unknown): boolean {
  const failure = databaseFailureOf(error);
  if (!failure || failure.kind === 'unknown') return false;
  return failure.kind !== 'sqlstate' || isTransientSqlState(failure.sqlState);
}

export function isTransientSqlState(state: string | undefined): boolean {
  return (
    state !== undefined &&
    (/^(08|53|57P)/.test(state) || state === '40001' || state === '40P01')
  );
}

// Five capitals could also be an errno (EPIPE), which is not a SQLSTATE.
const isSqlState = (code: string) =>
  /^[0-9A-Z]{5}$/.test(code) && !/^E[A-Z]{4}$/.test(code);

export function sqlStateOf(error: unknown): string | undefined {
  for (let current: unknown = error, depth = 0; current && depth < 5; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && isSqlState(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Runs an operation, replacing unexpected errors with a value-free PersistenceError. */
export async function guarded<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof OperationError) throw error;
    throw new PersistenceError(
      sqlStateOf(error),
      databaseFailureOf(error) ?? {
        kind: 'unknown',
        causeName: error instanceof Error ? error.name : typeof error,
      },
    );
  }
}

/** The name and allowlisted diagnostic only: an error's message may name an account. */
export function safeError(error: unknown): {
  error: string;
  cause?: string;
  http_status?: number;
  provider_code?: string;
} {
  const diagnostic =
    error instanceof Error && 'diagnostic' in error
      ? (error.diagnostic as
          | { cause?: string; httpStatus?: number; providerCode?: string }
          | undefined)
      : undefined;
  return {
    error: error instanceof Error ? error.name : 'unknown',
    ...(diagnostic?.cause ? { cause: diagnostic.cause } : {}),
    ...(diagnostic?.httpStatus ? { http_status: diagnostic.httpStatus } : {}),
    ...(diagnostic?.providerCode
      ? { provider_code: diagnostic.providerCode }
      : {}),
  };
}
