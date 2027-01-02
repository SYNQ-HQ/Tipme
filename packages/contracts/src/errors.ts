import type { StudioIssue } from './studio-check.js';

export const apiErrorCodes = [
  'VALIDATION_FAILED',
  'UNAUTHORIZED',
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'PAYLOAD_TOO_LARGE',
  'IDEMPOTENCY_CONFLICT',
  'QUOTE_EXPIRED',
  'QUOTE_ALREADY_USED',
  'TIP_NOT_PAYABLE',
  'UNAUTHENTICATED',
  'FORBIDDEN_ORIGIN',
  'CODE_INVALID',
  // The latest code, right but past its 10 minutes: a new one is the way on (18 Dec 2026).
  'CODE_EXPIRED',
  'SIGN_IN_LOCKED',
  // The bot check on sign-in codes (22 Dec 2026): no token, or one Cloudflare or TipMe refused; and
  // staff turning the switch on without its keys.
  'SIGN_IN_CHECK_REQUIRED',
  'SIGN_IN_CHECK_FAILED',
  'SIGN_IN_CHECK_NOT_SET_UP',
  'SIGN_IN_CHECK_KEYS_REFUSED',
  'SIGN_IN_CHECK_UNREACHABLE',
  // Invites to get a tip (28 Dec 2026): unknown or not theirs; used, over or cancelled; their own; ten
  // waiting; no name to put on it; a page TipMe paused.
  'TIP_INVITE_NOT_FOUND',
  'TIP_INVITE_CLOSED',
  'TIP_INVITE_OWN',
  'TIP_INVITES_FULL',
  'TIP_INVITE_NAME_NEEDED',
  'TIP_INVITES_NOT_ALLOWED',
  'HANDLE_TAKEN',
  'HANDLE_CHANGE_PRO_REQUIRED',
  'HANDLE_CHANGE_LIMIT',
  'ALREADY_HAS_PAGE',
  'HAS_BALANCE',
  'INSUFFICIENT_BALANCE',
  'WITHDRAWAL_TOO_SMALL',
  'WITHDRAWAL_BELOW_FEE',
  'WITHDRAWAL_FEE_CHANGED',
  'WITHDRAWAL_UNAVAILABLE',
  'WITHDRAWALS_PAUSED',
  'WITHDRAWALS_SWITCHED_OFF',
  // The withdrawal PIN (24 Dec 2026, ADR-0017): none set yet; none sent; a wrong one (`triesLeft`);
  // locked after five; the 24 hours after a new one, and the 72 hours after the sign-in email moved
  // when none can be replaced (both `availableFrom`); one too easy to guess.
  'WITHDRAWAL_PIN_NOT_SET',
  'WITHDRAWAL_PIN_REQUIRED',
  'WITHDRAWAL_PIN_WRONG',
  'WITHDRAWAL_PIN_LOCKED',
  'WITHDRAWAL_PIN_WAIT',
  'WITHDRAWAL_PIN_HELD',
  'WITHDRAWAL_PIN_TOO_EASY',
  // The website's lock (31 Dec 2026, ADR-0026): this browser was left for 15 minutes (423).
  'BROWSER_LOCKED',
  'PAYOUT_SETUP_NEEDED',
  'PAYOUT_DESTINATION_NEEDED',
  'PAYOUT_DESTINATION_REFUSED',
  'BANK_CHANGE_HELD',
  'PAYOUT_PROVIDER_UNAVAILABLE',
  'PRO_REQUIRED',
  'QR_DESIGN_PRO_REQUIRED',
  'COVER_DESIGN_PRO_REQUIRED',
  'THANKS_PRO_REQUIRED',
  'SOCIAL_LINKS_PRO_REQUIRED',
  'SOCIAL_LINK_UNAVAILABLE',
  'QR_ART_PHOTO_REQUIRED',
  'QR_ART_PHOTO_TOO_LARGE',
  'INVALID_IMAGE',
  'PHONE_TAKEN',
  'RECOVERY_PENDING',
  'FORBIDDEN',
  'ENROLMENT_INVALID',
  'OPS_LOCKED',
  'PAGE_SUSPENDED',
  'ISSUE_RESOLVED',
  'ISSUE_OUTCOME_REQUIRED',
  'ISSUE_PAYOUT_UNFINISHED',
  'PREVIEW_REQUIRED',
  'PROFILE_NOT_FOUND',
  'RATE_LIMITED',
  'LIVE_LIMIT',
  'LIVE_UNAVAILABLE',
  'DEPENDENCY_UNAVAILABLE',
  'EMAIL_VERIFICATION_REQUIRED',
  // Inviting an owner (25 Dec 2026): it needs the code emailed to the owner who invites; and none is
  // sent or taken for 72 hours after that owner's sign-in email changed (`availableFrom`).
  'OWNER_INVITE_CODE_NEEDED',
  'OWNER_INVITE_HELD',
  // For 72 hours after the sign-in email changes, the recovery email stays as it is (409).
  'RECOVERY_EMAIL_HELD',
  'OWNER_INVITE_OPEN',
  'PAYMENT_ACCOUNT_REQUIRED',
  'PROVIDER_OUTCOME_UNKNOWN',
  'COUNTRY_NOT_SUPPORTED',
  'PAYMENT_START_REJECTED',
  'TIPPING_NOT_OPEN',
  // You collect: the page has reached its holding cap and takes no new tips (refused from Task 12).
  'PAGE_PAUSED',
  // You collect (Task 12): a new account's first withdrawal is capped, and its Lagos day limited.
  'WITHDRAWAL_FIRST_CAP',
  'WITHDRAWAL_DAILY_LIMIT',
  // A business past what it can withdraw in a Lagos day (28 Dec 2026).
  'BUSINESS_DAILY_LIMIT',
  // You collect (Task 13): the bank couldn't name the account; no match with the recipient's name;
  // their verified name is locked (support changes it).
  'BANK_NAME_UNKNOWN',
  'NAME_MISMATCH',
  'NAME_LOCKED',
  'NAME_NOT_LOCKED',
  // Task 13 fix round 2: our payment partner answered for a bank checked under another name.
  'BANK_RECHECK_LATER',
  // You collect staff screens (Task 15): the money moved on since the screen was read; evidence
  // after the dispute's deadline; the partner's read-back doesn't show the transfer paid.
  'COLLECT_ACTION_REFUSED',
  'COLLECT_EVIDENCE_LATE',
  'COLLECT_READ_BACK_UNCONFIRMED',
  // Moving an older account to You collect (1 Jan 2027): it has taken money; moves are closed or this
  // person isn't on an older account; an offer is already open; the offer has lapsed or was taken back.
  'COLLECT_MOVE_HAS_TIPS',
  'COLLECT_MOVE_CANNOT_SEND',
  'COLLECT_MOVE_UNAVAILABLE',
  'COLLECT_MOVE_OFFERED',
  'COLLECT_MOVE_ENDED',
  'NO_CONFIRMED_TEST',
  'EMAIL_TAKEN',
  'EMAIL_INVALID',
  'UNSUBSCRIBE_INVALID',
  'TOO_MANY_CODES',
  'NO_SIGN_IN_EMAIL',
  'SAME_AS_SIGN_IN_EMAIL',
  'SIGN_IN_CODE_REQUIRED',
  'PROVIDER_NOT_ALLOWED',
  'PERMISSION_NOT_HELD',
  'FRESH_CODE_REQUIRED',
  'CODE_ALREADY_USED',
  'STAFF_ADMIN_BUSY',
  'ISSUE_OWN_ALERT',
  // Spec 2026-12-05 §4.5: a shared bank account is cleared only by the two-person action.
  'ISSUE_SAME_BANK_CLEAR',
  // Spec 2026-12-09 §3.4: a bank-name review closes only by staff approving or refusing it.
  'ISSUE_BANK_NAME_DECIDE',
  // ADR-0030: a business's new name closes only by staff approving or refusing it.
  'ISSUE_BUSINESS_NAME_DECIDE',
  'APPROVAL_OWN_REQUEST',
  'APPROVAL_NOT_YOURS',
  'APPROVAL_SUBJECT',
  'APPROVAL_CLOSED',
  'APPROVAL_EXPIRED',
  'APPROVAL_STALE',
  'APPROVAL_ALREADY_PENDING',
  'APPROVAL_NO_APPROVER',
  'CHANGELOG_SIGNATURE_INVALID',
  'CHANGELOG_EDITED_ELSEWHERE',
  'CHANGELOG_TEXT_NOT_ALLOWED',
  'CHANGELOG_NOT_FOUND',
  'ANNOUNCEMENT_NOT_FOUND',
  'ANNOUNCEMENT_EDITED_ELSEWHERE',
  'ANNOUNCEMENT_NOT_DRAFT',
  'ANNOUNCEMENT_NO_RECIPIENTS',
  'ANNOUNCEMENT_EMAIL_NOT_SET_UP',
  'PLAN_FEES_CONFIRM_REQUIRED',
  // Fee waivers (W11): a kind-wide TipMe-pays rule needs its estimated monthly cost confirmed.
  'FEE_WAIVER_CONFIRM_REQUIRED',
  'PRO_PRICE_NOT_SET',
  // Dashboard Home's business band (12 Dec 2026): no Business Pro price set yet.
  'BUSINESS_PRO_PRICE_NOT_SET',
  'PRO_PRICE_CHANGED',
  'PRO_PURCHASE_OPEN',
  'PRO_PAYMENT_IN_REVIEW',
  'PRO_ALREADY_RENEWED',
  // Pro sold in the phone app (ADR-0019).
  'PRO_PAID_IN_STORE',
  'STORE_SALES_OFF',
  'STORE_PURCHASE_NOT_FOUND',
  'STORE_PURCHASE_OTHER_ACCOUNT',
  'STORE_PURCHASE_PENDING',
  'STORE_PURCHASE_ENDED',
  'STORE_UNAVAILABLE',
  'PRO_CHECKOUT_UNAVAILABLE',
  'PRO_BILLING_OFF',
  'PRO_BALANCE_REFUSED',
  'PRO_REFUND_REFUSED',
  'TIP_REFUND_REFUSED',
  // You collect (plan Task 10): part of a collect tip can't be taken back; staff decide first.
  'TIP_REFUND_NEEDS_DECISION',
  'TIP_REFUND_NO_GAP',
  'PRO_REFUNDS_OFF',
  // A feature switch with nothing built behind it can't be turned on (16 Nov 2026).
  'SWITCH_NOT_BUILT',
  // The withdrawal PIN and the redesigned dashboard go on and off in one order (24 Dec 2026).
  'SWITCH_NEEDS_ANOTHER_ON',
  'SWITCH_NEEDED_BY_ANOTHER',
  'TIP_REFUNDS_OFF',
  'PRO_AUTO_RENEW_OFF',
  'PRO_AUTO_RENEW_NEEDS_EMAIL',
  'PAYOUT_CHANGED',
  'SELF_ACCESS_CHANGE',
  'ROLE_NAME_TAKEN',
  'USERNAME_BUILT_IN',
  'USERNAME_RESERVED',
  'USERNAME_HELD_BY_PAGE',
  'USERNAME_NOT_RESERVED',
  'TAKE_BACK_OPEN',
  'TAKE_BACK_NOT_FOUND',
  'TAKE_BACK_CLOSED',
  'USERNAME_IN_HOLD',
  'ALREADY_BRM',
  'BRM_ACCOUNT_NOT_FOUND',
  'CODE_TAKEN',
  'HANDOVER_LINK_NOT_FOUND',
  'HANDOVER_ACCOUNT_UNAVAILABLE',
  'CLAIM_LINK_INVALID',
  'HANDOVER_STAFF_ACCOUNT',
  'HANDOVER_ACCOUNT_CHANGED',
  'ROLE_IN_USE',
  'ROLE_PROTECTED',
  'STAFF_PROTECTED',
  'STAFF_CHANGED',
  'LAST_OWNER',
  'ROLE_HAS_FORMER_HOLDERS',
  'STAFF_EMAIL_TAKEN',
  'STAFF_NO_EMAIL',
  'STAFF_EMAIL_LOCKED',
  'STAFF_PHONE_LOCKED',
  'STAFF_CANNOT_DELETE',
  'STAFF_ALREADY_ENROLLED',
  // TipMe for businesses. Not being a manager is answered as BUSINESS_NOT_FOUND (rule 2).
  'BUSINESS_NOT_FOUND',
  'BUSINESS_SLUG_TAKEN',
  'LOCATION_SLUG_TAKEN',
  'SLUG_LOCKED',
  // A verified business's name was checked by TipMe: it is locked like its slugs.
  'BUSINESS_NAME_LOCKED',
  // Its new names (Business Pro, 1 Jan 2027): one is with staff; all of the year's are used.
  'BUSINESS_NAME_WAITING',
  'BUSINESS_NAME_LIMIT',
  'OWNER_REQUIRED',
  'INVITATION_INVALID',
  'INVITATIONS_BLOCKED',
  'INVITEE_UNAVAILABLE',
  'ALREADY_A_MEMBER',
  'MEMBER_NOT_TIPPABLE',
  'NOTE_NOT_OPEN',
  'BUSINESS_LAST_OWNER',
  // Only TipMe staff end another owner's seat, until the removal procedure ships (plan #204, E).
  'OWNER_REMOVAL_NEEDS_TIPME',
  'BUSINESS_NOT_VERIFIED',
  // TipMe paused the business: its money and its bank wait until it is restored.
  'BUSINESS_SUSPENDED',
  // Business Pro (plan Task A4): adding past the plan's limit. Nobody already there is touched.
  'BUSINESS_STAFF_LIMIT',
  'BUSINESS_LOCATION_LIMIT',
  // Business Free's limits after Business Pro (24 Dec 2026). To a supporter, a staff member or a
  // manager: tips there are paused (never why). To an owner saving who takes tips: a choice that
  // can't be saved; too soon after the last change (`availableFrom`); a business with no such limit.
  'TIPS_PAUSED_HERE',
  'FREE_CHOICE_INVALID',
  'FREE_CHOICE_WAIT',
  'FREE_LIMITS_NOT_NEEDED',
  // Business release 2 (R2-0).
  'SHARE_NOT_ALLOWED',
  'SHARE_CHANGE_TOO_SOON',
  'SHARE_NOT_OPEN',
  'TEAM_NOBODY_ON_SHIFT',
  'CARD_NOT_FOUND',
  'BALANCE_BELOW_ZERO',
  'TIP_NOT_REVERSIBLE',
  // Pro insights (earnings, Campaign Studio, recap, support).
  'EARNINGS_PRO_REQUIRED',
  'RECAP_PRO_REQUIRED',
  // What Business Pro adds (ADR-0027).
  'BUSINESS_PRO_REQUIRED',
  'CAMPAIGN_LIMIT',
  'CAMPAIGN_SLUG_TAKEN',
  'CAMPAIGN_SLUG_UNAVAILABLE',
  // Campaign pages (plan 2026-11-14 Phase A).
  'CAMPAIGN_PRO_REQUIRED',
  'CAMPAIGN_STOPPED',
  'CAMPAIGN_HEADLINE_NAME',
  'SUPPORT_TOO_MANY_OPEN',
  // Page Studio (plan 2026-11-12-page-studio, Task 7).
  'STUDIO_DRAFT_STALE',
  'STUDIO_DESIGN_CHECK_FAILED',
  'STUDIO_PRO_REQUIRED',
  'IMAGE_TOO_SMALL',
  'STUDIO_IMAGE_LIMIT',
  // TipMe Giving (plan 2026-11-26, Task 3). Not an admin reads as GIVING_ORGANISATION_NOT_FOUND.
  'GIVING_ORGANISATION_NOT_FOUND',
  'GIVING_SLUG_TAKEN',
  'GIVING_SLUG_RESERVED',
  'GIVING_SLUG_LOCKED',
  'GIVING_NAME_LOCKED',
  'GIVING_TYPE_LOCKED',
  'GIVING_QUICK_PICK_TOO_SMALL',
  // Task 4: admins and invitations (rulings G-R3, G-R16).
  'GIVING_ADMIN_LIMIT',
  'GIVING_PRO_REQUIRED',
  'GIVING_OWNER_REQUIRED',
  'GIVING_ORGANISATION_SUSPENDED',
  // Task 5: verification and staff review (G-R16).
  'GIVING_DOCUMENTS_MISSING',
  'GIVING_DOCUMENT_LIMIT',
  'GIVING_DOCUMENT_NOT_FOUND',
  'GIVING_VERIFICATION_CLOSED',
  'GIVING_NOT_WAITING',
  'GIVING_NOT_VERIFIED',
  // Task 6: categories (G-R16).
  'GIVING_CATEGORY_LIMIT',
  'GIVING_CATEGORY_HAS_GIFTS',
  'GIVING_CATEGORY_NOT_FOUND',
  // Task 7: branches (G-R16).
  'GIVING_BRANCH_NOT_FOUND',
  // Task 13: Giving Pro has no price yet, so it isn't for sale (O3, G-R16).
  'GIVING_PRO_NOT_FOR_SALE',
  // Task 18: starting a gift (G-R16). Not taking gifts: unverified or suspended (409); the amount
  // outside the platform minimum or the staff maximum (400); no real money flow chosen yet (503, O1).
  'GIVING_NOT_TAKING_GIFTS',
  // The live payments hold (spec 2026-12-14): no new gift starts, in words that blame nobody (409).
  'GIVING_NOT_OPEN',
  // Paying a gift on TipMe's own page (28 Dec 2026): it is decided, or its half hour is over (409).
  'GIFT_NOT_PAYABLE',
  'GIVING_AMOUNT_TOO_SMALL',
  'GIVING_AMOUNT_TOO_LARGE',
  'GIVING_COLLECTION_NOT_CHOSEN',
  // Task 19: the total the giver saw is not what the gift costs now (a fee waiver changed; 409).
  'GIVING_TOTAL_CHANGED',
  // Giving slice 2: route switching and the direct account (all 409).
  'GIVING_ROUTE_UNCHANGED',
  'GIVING_ROUTE_UNAVAILABLE',
  'GIVING_ROUTE_NOT_READY',
  'GIVING_ROUTE_SWITCH_PENDING',
  // Account reset (plan 2026-11-27, Task 2): the guard's refusals (409), staff resetting their own
  // page (403), a bank save that met a reset (409), and a reset page not set up again yet (404).
  'PAYMENT_IN_PROGRESS',
  'PAYOUT_IN_PROGRESS',
  'SHARE_IN_PROGRESS',
  'PRO_PAYMENT_IN_PROGRESS',
  'WITHDRAWAL_HOLD',
  'PAYMENT_SETUP_IN_PROGRESS',
  'BANK_CHANGE_IN_PROGRESS',
  'RECOVERY_OPEN',
  'CANNOT_RESET_SELF',
  'ACCOUNT_CHANGED',
  'PAGE_NOT_SET_UP',
  'INTERNAL_ERROR',
  // Giving slice 3: an organisation's bank and withdrawals. The bank's name did not match the
  // organisation's registered name (409); no registered name on file to check it against (409); a
  // withdrawal needs a bank first (409); an admin who may not withdraw (403); a settlement action
  // the caller may not take (403).
  'GIVING_BANK_NAME_MISMATCH',
  'GIVING_REGISTERED_NAME_MISSING',
  'GIVING_BANK_NEEDED',
  'GIVING_WITHDRAW_NOT_ALLOWED',
  'GIVING_SETTLEMENT_NOT_ALLOWED',
  // Developer webhooks (public API step 5): not the caller's endpoint (404); over the plan's or test
  // mode's endpoint limit (409); a URL that is not https, names a private host or address, or resolves
  // to one (422, with a reason); a resend for an endpoint that is off or deleted (409).
  'WEBHOOK_ENDPOINT_NOT_FOUND',
  'WEBHOOK_ENDPOINT_LIMIT',
  'WEBHOOK_URL_REFUSED',
  'WEBHOOK_ENDPOINT_DISABLED',
  // Developer dashboard (public API step 6a): not one of the caller's working keys (404); the plan's
  // live secret keys are all held (409); "Send a test event" on a live endpoint (409).
  'API_KEY_NOT_FOUND',
  'API_KEY_LIMIT',
  'WEBHOOK_TEST_ONLY',
  // A 24-hour roll while another key of that mode and kind is still in its 24 hours (409); no live key
  // made or rolled for 72 hours after an email change (409, with `availableFrom`); the account's 200
  // test events a UTC day are used (429).
  'API_KEY_ROLL_RUNNING',
  // OAuth apps (public API step 8): over the plan's apps (403, the board's slip); not the caller's
  // app (404); an action the app's review state doesn't allow (409, e.g. editing a suspended app).
  'APP_LIMIT_REACHED',
  'OAUTH_APP_NOT_FOUND',
  'OAUTH_APP_STATE',
  // App fees (step 9, review I-4): deleting an app that still has App earnings, fees on their way,
  // a withdrawal in flight or a balance below zero (409).
  'OAUTH_APP_HAS_EARNINGS',
  // Closing an account while a Giving organisation the person owns has money in it, or on its way (409).
  'GIVING_ORG_HAS_MONEY',
  'LIVE_KEY_HELD',
  'WEBHOOK_TEST_LIMIT',
  // Ops → Developers (public API step 10): no such leak alert (404); a limit cut below half its value
  // in force without `confirmLargeChange` (400, as PLAN_FEES_CONFIRM_REQUIRED).
  'KEY_ALERT_NOT_FOUND',
  'DEVELOPER_LIMITS_CONFIRM_REQUIRED',
  // App fees (public API step 9): an app fee this checkout can't carry (no grant, a direct recipient,
  // switch off or no cap; 422); above the app's setting, the person's allowed fee or the cap (422);
  // turning `developer_app_fees` on before the cap is stored (409).
  'APP_FEE_UNAVAILABLE',
  'APP_FEE_TOO_HIGH',
  'APP_FEE_CAP_NOT_SET',
  // Review I-2: the hosted page's Pay sent another app fee than the one that applies now (409; the
  // page reads again and shows it). Approved default 9: turning `developer_app_fees` on before
  // staff have recorded the sandbox test as passed (409).
  'APP_FEE_CHANGED',
  'APP_FEE_SANDBOX_NOT_PASSED',
  // I-3 (owner, 21 Dec 2026, option 1): saving a fee on an app whose owner isn't on You collect
  // (422): App earnings move to the owner's receive-only account, which only You collect has.
  'APP_FEE_OWNER_NOT_COLLECT',
  // Tips from abroad (ADR-0018): not offered here now, or no rate that can be trusted (409); and
  // turning `dollar_tips` on with no settings stored, or where real money moves and exchanging the
  // dollars isn't approved yet (both 409).
  'DOLLAR_TIPS_CLOSED',
  'DOLLAR_TIPS_NOT_SET',
  'DOLLAR_EXCHANGE_NOT_READY',
] as const;
export type ApiErrorCode = (typeof apiErrorCodes)[number];

/** `reference` is the trace ID support uses to find the request; `fields` holds paths only, never values. */
export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode;
    message: string;
    reference: string;
    fields?: string[];
    /** A fixed code saying more about the refusal, never request data. */
    reason?: string;
    /** STUDIO_DESIGN_CHECK_FAILED: the server's design check of the person's own draft. */
    issues?: StudioIssue[];
    /**
     * FEE_WAIVER_CONFIRM_REQUIRED from `POST /v1/ops/fee-waivers`: the live estimate of the monthly
     * cost (minor units, digits), for the screen to show and confirm. `reason` is `confirm_cost`
     * when no figure was confirmed, `estimate_moved` when the one sent is no longer the live one.
     */
    costEstimateMinor?: string;
    /**
     * GIVING_TOTAL_CHANGED from `POST /v1/gifts`: what the gift costs the giver now (minor units,
     * digits), for the summary to show before the giver gives again (Task 19).
     */
    giverTotalMinor?: string;
    /**
     * When this can be done again (ISO 8601). LIVE_KEY_HELD: live keys can be made or rolled.
     * FREE_CHOICE_WAIT: who takes tips can be changed. WITHDRAWAL_PIN_WAIT: withdrawals open. WITHDRAWAL_PIN_HELD: the PIN can be replaced.
     * RECOVERY_EMAIL_HELD: the recovery email can be added, changed or removed.
     * OWNER_INVITE_HELD: an owner can be invited. OWNER_INVITE_OPEN: that person's open invitation ends.
     */
    availableFrom?: string;
    /** WITHDRAWAL_PIN_WRONG: tries left before withdrawals lock, 1 to 4. */
    triesLeft?: number;
    /**
     * SIGN_IN_LOCKED and TOO_MANY_CODES from a route that sends an email code: whole seconds until a
     * new code can be asked for (the lock's end, or when the oldest code of the hour ages out). The
     * same figure is sent as `Retry-After`.
     */
    retryAfterSeconds?: number;
  };
}

/** PRD response convention for versioned (/v1) routes: `{ data, meta? }` on success, `{ error }` on failure. */
export interface ApiDataResponse<T> {
  data: T;
  meta?: Record<string, unknown>;
}
