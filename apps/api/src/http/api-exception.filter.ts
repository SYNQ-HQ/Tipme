import {
  Catch,
  HttpException,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import type {
  ApiErrorCode,
  ApiErrorResponse,
  ChangelogTextProblem,
} from '@tipme/contracts';
import {
  databaseFailureOf,
  isDatabaseAvailabilityFailure,
  OperationError,
  PersistenceError,
  type DatabaseFailure,
  type OperationErrorCode,
} from '@tipme/database';
import { GIVING_COPY, GIVING_ROUTE_COPY } from '@tipme/contracts/copy';
import { CURRENT_FEE_POLICY, withdrawalMinimumMinor } from '@tipme/domain';
import type { ErrorReporter, Logger } from '@tipme/observability';
import { WITHDRAW_FEE_COPY } from '@tipme/contracts/copy';
import { NGN_PAYOUT_FEE_MINOR } from '@tipme/payments';
import { RateLimitedException } from '../checkout/rate-limit.guard.js';
import {
  CodedHttpException,
  FeeWaiverConfirmException,
  GiftTotalChangedException,
  CodeWaitException,
  LiveKeyHeldException,
  StudioCheckFailedException,
  WithdrawalPinHeldException,
} from './coded.exception.js';
import { isRetryablePersistenceError } from '../webhooks/retryable.js';
import { referenceOf } from './reference.js';
import { ValidationFailedException } from './zod-validation.pipe.js';

/** Whole naira with the ISO code, from minor units: NGN 2,000. */
const wholeNgn = (minor: bigint) =>
  `NGN ${(minor / 100n).toLocaleString('en-US')}`;

/** Thrown when Postgres/Redis cannot serve a request in time. */
export class DependencyUnavailableError extends Error {
  override readonly name = 'DependencyUnavailableError';
}

// Fixed messages: framework and parser messages can quote request input.
const messages: Record<ApiErrorCode, string> = {
  BUSINESS_NOT_FOUND: 'That business does not exist.',
  // TipMe Giving: every word an organisation reads comes from GIVING_COPY.
  GIVING_ORGANISATION_NOT_FOUND: GIVING_COPY.errors.organisationNotFound,
  GIVING_SLUG_TAKEN: GIVING_COPY.errors.slugTaken,
  GIVING_SLUG_RESERVED: GIVING_COPY.errors.slugReserved,
  GIVING_SLUG_LOCKED: GIVING_COPY.errors.slugLocked,
  GIVING_NAME_LOCKED: GIVING_COPY.errors.nameLocked,
  GIVING_TYPE_LOCKED: GIVING_COPY.errors.typeLocked,
  GIVING_QUICK_PICK_TOO_SMALL: GIVING_COPY.errors.quickPickTooSmall(
    wholeNgn(CURRENT_FEE_POLICY.minTipMinor),
  ),
  GIVING_ADMIN_LIMIT: GIVING_COPY.errors.adminLimit,
  GIVING_PRO_REQUIRED: GIVING_COPY.errors.proRequired,
  GIVING_OWNER_REQUIRED: GIVING_COPY.errors.ownerRequired,
  GIVING_ORGANISATION_SUSPENDED: GIVING_COPY.errors.organisationSuspended,
  GIVING_DOCUMENTS_MISSING: GIVING_COPY.errors.documentsMissing,
  GIVING_DOCUMENT_LIMIT: GIVING_COPY.errors.documentLimit,
  GIVING_DOCUMENT_NOT_FOUND: GIVING_COPY.errors.documentNotFound,
  GIVING_VERIFICATION_CLOSED: GIVING_COPY.errors.verificationClosed,
  GIVING_NOT_WAITING: GIVING_COPY.errors.notWaiting,
  GIVING_NOT_VERIFIED: GIVING_COPY.errors.notVerified,
  GIVING_CATEGORY_LIMIT: GIVING_COPY.errors.categoryLimit,
  GIVING_CATEGORY_HAS_GIFTS: GIVING_COPY.errors.categoryHasGifts,
  GIVING_CATEGORY_NOT_FOUND: GIVING_COPY.errors.categoryNotFound,
  GIVING_BRANCH_NOT_FOUND: GIVING_COPY.errors.branchNotFound,
  GIVING_PRO_NOT_FOR_SALE: GIVING_COPY.errors.proNotForSale,
  // Task 18: starting a gift.
  GIVING_NOT_TAKING_GIFTS: GIVING_COPY.errors.notTakingGifts,
  // The live payments hold: the general "opens soon" words, never the organisation's state.
  GIVING_NOT_OPEN: `${GIVING_COPY.page.giveNotOpen} Nothing was charged.`,
  GIFT_NOT_PAYABLE: 'This gift can no longer be paid.',
  GIVING_AMOUNT_TOO_SMALL: GIVING_COPY.errors.amountTooSmall(
    wholeNgn(CURRENT_FEE_POLICY.minTipMinor),
  ),
  GIVING_AMOUNT_TOO_LARGE: GIVING_COPY.errors.amountTooLarge,
  GIVING_COLLECTION_NOT_CHOSEN: GIVING_COPY.errors.collectionNotChosen,
  GIVING_TOTAL_CHANGED: GIVING_COPY.errors.totalChanged,
  EARNINGS_PRO_REQUIRED:
    'Past periods, your average tip, best day and notes are part of TipMe Pro.',
  RECAP_PRO_REQUIRED: 'The monthly recap is part of TipMe Pro.',
  BUSINESS_PRO_REQUIRED: 'Reports come with Business Pro.',
  // Page Studio (plan 2026-11-12-page-studio).
  STUDIO_DRAFT_STALE:
    'Your page was changed somewhere else. Load the latest version, then save again.',
  STUDIO_DESIGN_CHECK_FAILED:
    'Your page can’t be published yet. Fix what the design check lists first; your draft is saved.',
  STUDIO_PRO_REQUIRED: 'This part of Page Studio needs TipMe Pro.',
  IMAGE_TOO_SMALL:
    'This photo is too small. Choose one at least 600 pixels on its shortest side, so it looks sharp on every screen.',
  STUDIO_IMAGE_LIMIT:
    'Page Studio keeps up to 48 photos. Remove one you no longer use, then try again.',
  CAMPAIGN_LIMIT:
    'You’ve used all your campaign links. Stop one to make another.',
  CAMPAIGN_SLUG_TAKEN:
    'You already have a campaign with that link. Try another.',
  CAMPAIGN_SLUG_UNAVAILABLE: 'That link ending can’t be used. Try another one.',
  CAMPAIGN_PRO_REQUIRED: 'A page for each campaign is part of TipMe Pro.',
  CAMPAIGN_STOPPED: 'This campaign has stopped, so its page can’t change.',
  CAMPAIGN_HEADLINE_NAME:
    'Use your own name in the headline, not someone else’s name or username.',
  SUPPORT_TOO_MANY_OPEN:
    'You have 3 requests waiting. We’ll answer those first.',
  BUSINESS_SLUG_TAKEN: 'That address is taken. Try another.',
  LOCATION_SLUG_TAKEN:
    'This business already has a location with that address.',
  SLUG_LOCKED:
    'The address can’t change once the business is verified, because printed codes use it.',
  BUSINESS_NAME_LOCKED:
    'Your name was checked by TipMe. To change it, contact TipMe.',
  BUSINESS_NAME_WAITING: 'We’re still checking the last name you sent.',
  BUSINESS_NAME_LIMIT: 'You’ve used all 3 name changes this year.',
  OWNER_REQUIRED: 'Only an owner of this business can do that.',
  // For whoever calls the API. A web page left open from before shows its own words instead:
  // "We couldn't send that. Please try again."
  OWNER_INVITE_CODE_NEEDED:
    'Inviting an owner now needs a code we email you. Refresh this page, then invite them again.',
  RECOVERY_EMAIL_HELD:
    'Your sign-in email changed recently. For your safety, your recovery email stays as it is for 72 hours after a change.',
  OWNER_INVITE_HELD:
    'Your sign-in email changed recently, so you can’t invite an owner yet.',
  OWNER_INVITE_OPEN:
    'That person already has an open invitation to be an owner. Cancel it to send a new one.',
  // Shared by Business and Giving, so it names neither (each web screen shows its own words).
  INVITATION_INVALID:
    'That invitation isn’t valid any more. Ask whoever invited you for a new one.',
  INVITATIONS_BLOCKED:
    'This person isn’t taking invitations from your business.',
  INVITEE_UNAVAILABLE: 'No TipMe page can be invited with that username.',
  ALREADY_A_MEMBER: 'You’ve already joined.',
  MEMBER_NOT_TIPPABLE: 'Your TipMe page needs to be live first.',
  NOTE_NOT_OPEN: 'A note can’t be added to this tip.',
  BUSINESS_LAST_OWNER:
    'Make someone else an owner of the business first, or close it.',
  OWNER_REMOVAL_NEEDS_TIPME:
    'To remove an owner, contact TipMe support. We check it with both owners first.',
  BUSINESS_NOT_VERIFIED: 'This business isn’t verified yet.',
  BUSINESS_SUSPENDED:
    'TipMe has paused this business, so its bank account can’t be changed for now. Questions: support@usetipme.xyz',
  BUSINESS_STAFF_LIMIT: 'Your business is at its staff limit.',
  BUSINESS_LOCATION_LIMIT: 'Your business is at its location limit.',
  // Said to supporters, staff and managers alike, so never why.
  TIPS_PAUSED_HERE: 'Tips here are paused right now.',
  FREE_CHOICE_INVALID:
    'Choose an open location and staff who work there, then save again.',
  FREE_CHOICE_WAIT:
    'You can change who takes tips once every 30 days. You can still fill an empty place on the list.',
  FREE_LIMITS_NOT_NEEDED: 'This business has no limit on who takes tips.',
  SHARE_NOT_ALLOWED: 'A share isn’t possible here.',
  SHARE_CHANGE_TOO_SOON:
    'A share can change at most once a month. Try a later start date.',
  SHARE_NOT_OPEN: 'This proposal can’t be answered any more.',
  TEAM_NOBODY_ON_SHIFT:
    'Nobody is on shift here right now. Tip someone from the list instead.',
  CARD_NOT_FOUND: 'That table card does not exist.',
  BALANCE_BELOW_ZERO:
    'Withdrawals are paused until the balance is back above zero.',
  TIP_NOT_REVERSIBLE:
    'Nothing of this tip is left to take back, or the refund is more than what is left.',
  PERMISSION_NOT_HELD:
    'You can only give or take away access you hold yourself.',
  FRESH_CODE_REQUIRED: 'Enter a code from your authenticator to do this.',
  CODE_ALREADY_USED:
    'That code has just been used. Wait for the next one in your app.',
  STAFF_ADMIN_BUSY:
    'Another staff change is in progress and nothing was changed. Please try again in a moment.',
  ISSUE_SAME_BANK_CLEAR:
    'Clear this from You collect → Transfers. It needs a second person.',
  ISSUE_BANK_NAME_DECIDE:
    'Approve or refuse this from You collect → Bank names.',
  ISSUE_BUSINESS_NAME_DECIDE:
    'Approve or refuse this on the business’s own page in Ops.',
  ISSUE_OWN_ALERT:
    'Someone else has to close this one, because it records your own action. With nobody else, it closes by itself after 30 days.',
  PAYOUT_CHANGED:
    'This withdrawal changed, so nothing was done. Look at it again.',
  APPROVAL_OWN_REQUEST:
    'Someone else has to decide this one, because you asked for it.',
  APPROVAL_NOT_YOURS: 'Only the person who asked can cancel this request.',
  APPROVAL_SUBJECT:
    'Someone else has to decide this one, because it is about you.',
  APPROVAL_CLOSED:
    'This request has already been closed. Nothing more was done.',
  APPROVAL_EXPIRED:
    'This request passed its 24 hours, so it has closed. Nothing ran. Ask again if it is still needed.',
  APPROVAL_STALE:
    'Things have changed since this was asked for, so it stopped and nothing ran. Ask again if it is still needed.',
  APPROVAL_ALREADY_PENDING:
    'You already have this same request waiting. Cancel it first, then you can act.',
  // Changelog (plan 2026-11-05). The routes that return these arrive in later PRs.
  APPROVAL_NO_APPROVER: 'Nobody who can approve this is set up yet.',
  CHANGELOG_SIGNATURE_INVALID: 'The request signature was not accepted.',
  CHANGELOG_EDITED_ELSEWHERE:
    'Someone else changed this entry since you opened it. Reload to see their change.',
  CHANGELOG_TEXT_NOT_ALLOWED:
    'This text can’t be shown to users as it is. Change it and try again.',
  CHANGELOG_NOT_FOUND: 'There is no changelog entry with that number.',
  ANNOUNCEMENT_NOT_FOUND: 'There is no announcement with that id.',
  ANNOUNCEMENT_EDITED_ELSEWHERE:
    'Someone else changed this announcement while you were working. Nothing changed.',
  ANNOUNCEMENT_NOT_DRAFT:
    'This announcement is no longer a draft, so it can’t be changed or sent again.',
  ANNOUNCEMENT_NO_RECIPIENTS:
    'Nobody in this audience can get announcements right now. Nothing was sent.',
  ANNOUNCEMENT_EMAIL_NOT_SET_UP:
    'Announcement email isn’t set up on this server, so nothing can be sent.',
  PLAN_FEES_CONFIRM_REQUIRED:
    'That moves a rate by more than 2 percentage points. Confirm the big change to go ahead.',
  FEE_WAIVER_CONFIRM_REQUIRED:
    'TipMe paying this fee for every account has a cost. Confirm the estimated monthly cost to go ahead.',
  PRO_PRICE_NOT_SET: 'The Pro price isn’t set yet.',
  BUSINESS_PRO_PRICE_NOT_SET: 'The Business Pro price isn’t set yet.',
  PRO_PRICE_CHANGED:
    'The Pro price has changed. Check the new price and try again.',
  PRO_PURCHASE_OPEN:
    'A Pro payment is already open. Finish it, or wait for it to end.',
  PRO_PAYMENT_IN_REVIEW:
    'We’re still checking your last payment, so a new one can’t be started yet.',
  PRO_ALREADY_RENEWED: 'Your next Pro month is already paid.',
  PRO_CHECKOUT_UNAVAILABLE:
    'Paying for Pro isn’t available right now. Nothing was charged. Please try again later.',
  PRO_BILLING_OFF: 'Buying Pro isn’t open yet.',
  PRO_PAID_IN_STORE:
    'Your Pro is already paid through your phone’s app store. Nothing was charged.',
  STORE_SALES_OFF: 'Buying Pro in the app isn’t open yet.',
  STORE_PURCHASE_NOT_FOUND:
    'We couldn’t find this purchase with the app store.',
  STORE_PURCHASE_OTHER_ACCOUNT:
    'This purchase belongs to a different TipMe account. Sign in to that account to use it.',
  STORE_PURCHASE_PENDING:
    'The app store hasn’t finished taking this payment yet. Pro starts when it does.',
  STORE_PURCHASE_ENDED: 'This subscription has ended.',
  STORE_UNAVAILABLE:
    'We couldn’t reach the app store to check your purchase. We’ll keep trying.',
  PRO_BALANCE_REFUSED:
    'Our payment partner couldn’t take this from your balance. Nothing was paid. You can pay by card or bank transfer instead.',
  PRO_REFUND_REFUSED: 'This Pro payment can’t be refunded.',
  TIP_REFUND_REFUSED: 'This tip can’t be refunded.',
  TIP_REFUND_NEEDS_DECISION:
    'Part of this tip can’t be taken back first. Going ahead means TipMe absorbs it, which a second person decides.',
  TIP_REFUND_NO_GAP:
    'Everything this tip gave can be taken back first, so there is nothing for TipMe to absorb. Ask for the refund instead.',
  PRO_REFUNDS_OFF: 'Pro refunds aren’t switched on.',
  SWITCH_NOT_BUILT:
    'Nothing is built behind this switch yet, so it can’t be turned on.',
  SWITCH_NEEDS_ANOTHER_ON:
    '“Withdrawal PIN”, “Business Free limits after Business Pro”, “Pro suggestions”, “Website lock” and “Business Pro extras” need the redesigned dashboard on for everyone. Turn that on first.',
  SWITCH_NEEDED_BY_ANOTHER:
    'Something that is on needs the redesigned dashboard. Turn off “Withdrawal PIN”, “Business Free limits after Business Pro”, “Pro suggestions”, “Website lock” and “Business Pro extras” first.',
  TIP_REFUNDS_OFF: 'Tip refunds aren’t switched on.',
  PRO_AUTO_RENEW_OFF: 'Auto-renew isn’t available.',
  PRO_AUTO_RENEW_NEEDS_EMAIL:
    'Add an email address to your account to turn on auto-renew. Nothing was charged.',
  SELF_ACCESS_CHANGE: 'You can’t change your own access.',
  ROLE_NAME_TAKEN: 'A role with that name already exists.',
  USERNAME_BUILT_IN:
    'TipMe’s own list already reserves this username. It can’t be reserved or released here.',
  USERNAME_RESERVED: 'This username is already reserved.',
  USERNAME_HELD_BY_PAGE:
    'A page has this username, now or as an old one. To take it, ask to take it back.',
  USERNAME_NOT_RESERVED: 'This username isn’t reserved.',
  TAKE_BACK_OPEN: 'This username already has a take-back under way.',
  TAKE_BACK_NOT_FOUND: 'We couldn’t find that take-back.',
  TAKE_BACK_CLOSED: 'This take-back has already finished.',
  USERNAME_IN_HOLD:
    'A deleted page’s hold on this username hasn’t ended yet, so it can’t be handed over.',
  ALREADY_BRM: 'This account is a BRM already.',
  CODE_TAKEN: 'That code is taken. A code never repeats, even switched off.',
  BRM_ACCOUNT_NOT_FOUND:
    'That account no longer exists, so it can’t be made a BRM again.',
  HANDOVER_LINK_NOT_FOUND: 'This username has no open claim link.',
  HANDOVER_ACCOUNT_UNAVAILABLE: 'This account can’t take a username right now.',
  CLAIM_LINK_INVALID:
    'This claim link doesn’t work any more. Ask the TipMe team for a new one.',
  HANDOVER_STAFF_ACCOUNT: 'Staff accounts can’t receive a username this way.',
  HANDOVER_ACCOUNT_CHANGED:
    'The account changed while this was happening. Nothing changed; try again.',
  ROLE_IN_USE: 'Move everyone off this role before deleting it.',
  ROLE_PROTECTED: 'This built-in role can’t be changed.',
  STAFF_PROTECTED: 'This person’s access can’t be adjusted.',
  STAFF_CHANGED: 'This person’s role just changed. Check it and try again.',
  LAST_OWNER: 'The last active owner can’t be removed or demoted.',
  ROLE_HAS_FORMER_HOLDERS:
    'People who were removed held this role, and their history keeps it, so it can’t be deleted. You can rename it or untick its permissions.',
  STAFF_EMAIL_TAKEN:
    'That mailbox already belongs to staff (dots and +tags count as the same address). To bring back someone removed, use their exact address.',
  STAFF_EMAIL_LOCKED:
    'Staff can’t change their sign-in email here. Contact the owner, who can have it changed.',
  STAFF_PHONE_LOCKED:
    'Staff can’t change their phone number here. Ask an owner.',
  STAFF_CANNOT_DELETE:
    'Staff accounts can’t be deleted. Ask an owner to remove your staff access first.',
  STAFF_ALREADY_ENROLLED:
    'This person has already set up their authenticator. An owner can reset it instead.',
  STAFF_NO_EMAIL:
    'This person has no verified email to send a link to. Use grant-owner on the server.',
  VALIDATION_FAILED: 'The request was not valid.',
  UNAUTHORIZED: 'Unauthorized.',
  NOT_FOUND: 'Not found.',
  METHOD_NOT_ALLOWED: 'Method not allowed.',
  PAYLOAD_TOO_LARGE: 'The request body is too large.',
  IDEMPOTENCY_CONFLICT:
    'This Idempotency-Key was already used with a different request.',
  QUOTE_EXPIRED: 'The quote has expired. Please get a new one.',
  QUOTE_ALREADY_USED: 'The quote was already used.',
  TIP_NOT_PAYABLE: 'This tip can no longer be paid.',
  UNAUTHENTICATED: 'Please sign in.',
  FORBIDDEN_ORIGIN: 'This request must come from the TipMe website.',
  CODE_INVALID:
    'That code is not right or has expired. Please check it or ask for a new one.',
  CODE_EXPIRED: 'That code has expired. Send a new one.',
  // Neutral on the time: a code request carries the exact wait in retryAfterSeconds (review of #550, M2).
  SIGN_IN_LOCKED: 'Too many wrong codes. Please wait a while and try again.',
  SIGN_IN_CHECK_REQUIRED:
    'A quick check that you’re not a robot is needed first. Refresh the page and try again.',
  SIGN_IN_CHECK_FAILED:
    'We couldn’t confirm you’re not a robot. Please try again.',
  SIGN_IN_CHECK_NOT_SET_UP:
    'This needs both TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY in the API’s settings first, so it can’t be turned on.',
  SIGN_IN_CHECK_KEYS_REFUSED:
    'Cloudflare refused these keys, so it can’t be turned on. Check that TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY aren’t swapped or mistyped, and are both from this website’s widget.',
  SIGN_IN_CHECK_UNREACHABLE:
    'Cloudflare gave no usable answer about the keys, so it can’t be turned on yet. Try again in a few minutes.',
  HANDLE_TAKEN: 'That username is not available. Please choose another.',
  HANDLE_CHANGE_PRO_REQUIRED: 'Username changes are part of TipMe Pro.',
  HANDLE_CHANGE_LIMIT:
    'You’ve used all your username changes. Contact the TipMe team at support@usetipme.xyz to change it again.',
  ALREADY_HAS_PAGE: 'You already have a page.',
  INSUFFICIENT_BALANCE: 'That is more than your available balance.',
  WITHDRAWAL_TOO_SMALL: `The smallest withdrawal is ${wholeNgn(withdrawalMinimumMinor())}.`,
  WITHDRAWAL_BELOW_FEE: WITHDRAW_FEE_COPY.belowFee(
    wholeNgn(NGN_PAYOUT_FEE_MINOR),
  ),
  WITHDRAWAL_FEE_CHANGED: WITHDRAW_FEE_COPY.changed,
  WITHDRAWAL_UNAVAILABLE:
    'Withdrawals are not available yet for tips paid through this payment provider.',
  WITHDRAWALS_SWITCHED_OFF:
    'Withdrawals are paused for now. Your balance is safe.',
  WITHDRAWALS_PAUSED:
    'Withdrawals are paused while support checks your account. Questions: support@usetipme.xyz',
  WITHDRAWAL_PIN_NOT_SET:
    'Set a withdrawal PIN first. You’ll enter it each time you withdraw.',
  WITHDRAWAL_PIN_REQUIRED: 'Enter your withdrawal PIN.',
  // With the tries left added (refusalDetails).
  WITHDRAWAL_PIN_WRONG: 'That PIN isn’t right.',
  WITHDRAWAL_PIN_LOCKED:
    'The wrong PIN was entered 5 times. Your balance is safe. Set a new PIN to withdraw again.',
  WITHDRAWAL_PIN_WAIT:
    'You set a new PIN, so withdrawals wait 24 hours. This protects your money if someone else changed it.',
  WITHDRAWAL_PIN_HELD:
    'Your sign-in email changed recently, so your PIN can’t be changed yet.',
  WITHDRAWAL_PIN_TOO_EASY: 'That PIN is too easy to guess. Try another.',
  BROWSER_LOCKED: 'TipMe is locked in this browser. Unlock it to carry on.',
  PAYOUT_SETUP_NEEDED: 'Finish setting up how you get paid to withdraw.',
  PAYOUT_DESTINATION_NEEDED: 'Add the bank account you want to be paid to.',
  PAYOUT_DESTINATION_REFUSED:
    'The payment provider could not accept this bank account.',
  PAYOUT_PROVIDER_UNAVAILABLE:
    'We can’t reach our payment partner right now. Try again in a few minutes.',
  BANK_CHANGE_HELD:
    'Your sign-in email changed recently, so your bank account can’t be added or changed yet.',
  PRO_REQUIRED: 'Choosing your own tip amounts is part of TipMe Pro.',
  QR_DESIGN_PRO_REQUIRED: 'Saving a Pro QR design is part of TipMe Pro.',
  COVER_DESIGN_PRO_REQUIRED: 'This cover choice is part of TipMe Pro.',
  THANKS_PRO_REQUIRED: 'Card styles and your signature are part of TipMe Pro.',
  SOCIAL_LINK_UNAVAILABLE:
    'OnlyFans and Fansly links can’t be added right now.',
  SOCIAL_LINKS_PRO_REQUIRED:
    'More than 3 links, Pro sites, a featured link and your own order are part of TipMe Pro.',
  QR_ART_PHOTO_REQUIRED:
    'The photo mosaic is made from your page photo. Add a photo to your page first.',
  QR_ART_PHOTO_TOO_LARGE:
    'Your page photo is too large for the photo mosaic. Upload a smaller photo and try again.',
  INVALID_IMAGE: 'Please choose a JPEG, PNG or WebP photo.',
  PHONE_TAKEN: 'That number belongs to another account.',
  RECOVERY_PENDING:
    'This number is waiting to be moved to an account. Please try again when the 24 hours are up.',
  HAS_BALANCE:
    'Your page cannot be deleted while money is still confirming or in your balance.',
  PROFILE_NOT_FOUND: 'That profile does not exist.',
  FORBIDDEN: 'Your admin role does not allow this.',
  ENROLMENT_INVALID:
    'That enrolment code is not right or has expired. Ask an owner for a new one, or use pnpm ops:grant-owner.',
  OPS_LOCKED: 'Too many wrong codes. Admin access is locked for 15 minutes.',
  PAGE_SUSPENDED:
    'TipMe has paused your page, so it cannot go live. See the note on your dashboard.',
  ISSUE_RESOLVED: 'This issue is already resolved.',
  ISSUE_OUTCOME_REQUIRED: 'Choose how this money issue was settled.',
  ISSUE_PAYOUT_UNFINISHED:
    'This withdrawal hasn’t finished. Use “Act on this withdrawal” on the issue page.',
  PREVIEW_REQUIRED:
    'This is a private preview. Please sign in with the preview password.',
  RATE_LIMITED: 'Too many requests. Please wait and retry.',
  LIVE_LIMIT:
    'Too many live connections are open. This page will refresh on its own.',
  LIVE_UNAVAILABLE: 'Live updates are busy. This page will refresh on its own.',
  DEPENDENCY_UNAVAILABLE:
    'A required service is temporarily unavailable. Please retry.',
  EMAIL_VERIFICATION_REQUIRED:
    'Verify your email address before connecting a payment account.',
  PAYMENT_ACCOUNT_REQUIRED:
    'Connect and activate a payment account before accepting tips.',
  EMAIL_TAKEN: 'That email is already used by another TipMe account.',
  EMAIL_INVALID: 'That email address is not valid.',
  UNSUBSCRIBE_INVALID: 'That unsubscribe link is not valid.',
  TOO_MANY_CODES: 'Too many codes were requested for that address.',
  NO_SIGN_IN_EMAIL: 'This account has no sign-in email.',
  SAME_AS_SIGN_IN_EMAIL:
    'Your recovery email must be different from your sign-in email.',
  SIGN_IN_CODE_REQUIRED:
    'Changing your recovery email needs a code sent to your sign-in email.',
  NO_CONFIRMED_TEST:
    'Send a test through this provider and confirm it arrived before making it active.',
  PROVIDER_NOT_ALLOWED: 'This provider can’t be made active in production.',
  PAYMENT_START_REJECTED:
    'The payment provider refused to start this payment. Nothing was charged.',
  TIPPING_NOT_OPEN: 'Tipping opens soon. Nothing was charged.',
  PAGE_PAUSED: 'This page can’t take tips right now. Please try again later.',
  // You collect (spec §8, §10). The amounts are admin settings: withdrawalLimitMessage puts them in.
  WITHDRAWAL_FIRST_CAP: 'New accounts have a limit on their first withdrawal.',
  WITHDRAWAL_DAILY_LIMIT:
    'New accounts have a limit on what they can withdraw each day.',
  BUSINESS_DAILY_LIMIT:
    'A business has a limit on what it can withdraw each day.',
  // You collect (Task 13, spec §10).
  BANK_NAME_UNKNOWN:
    'We couldn’t find this account. Check the bank and account number.',
  NAME_MISMATCH: 'This account isn’t in your name. Use one that is.',
  NAME_LOCKED:
    'Your verified name can only be changed by support. Contact support@usetipme.xyz.',
  NAME_NOT_LOCKED: 'This person has no verified name to change.',
  BANK_RECHECK_LATER:
    'We can’t check this account again right now. Use another account, or contact support@usetipme.xyz.',
  COLLECT_MOVE_HAS_TIPS:
    'Your page has had a tip since this was offered, so it can’t move yet. Nothing has changed.',
  COLLECT_MOVE_CANNOT_SEND:
    'The old account has money on it and can’t send it yet. Nothing has changed.',
  COLLECT_MOVE_UNAVAILABLE: 'Moving isn’t open right now. Nothing has changed.',
  COLLECT_MOVE_OFFERED: 'They already have an offer that hasn’t ended.',
  COLLECT_MOVE_ENDED: 'This offer has ended. Nothing has changed.',
  // Staff only (Task 15).
  COLLECT_ACTION_REFUSED:
    'This can’t be done now: the money has moved on since this screen was read. Reload to see where it stands.',
  COLLECT_EVIDENCE_LATE:
    'The deadline to answer this dispute has passed, so evidence can’t be sent.',
  COLLECT_READ_BACK_UNCONFIRMED:
    'The payment partner doesn’t show this transfer paid for its amount, so it can’t be recorded as paid.',
  PROVIDER_OUTCOME_UNKNOWN:
    'The provider may have accepted the request. Do not retry; contact support.',
  COUNTRY_NOT_SUPPORTED:
    'Payment accounts can’t be set up in that country. Choose one from the list.',
  // Account reset (plan 2026-11-27): staff meet these when starting a reset (the ops card shows its
  // own words, Task 15); the person's confirm answers 200 with a state instead (R5).
  PAYMENT_IN_PROGRESS: 'A tip to them is still being paid.',
  PAYOUT_IN_PROGRESS: 'A withdrawal is on its way.',
  SHARE_IN_PROGRESS: 'A business share is still moving.',
  PRO_PAYMENT_IN_PROGRESS: 'A Pro payment isn’t settled yet.',
  WITHDRAWAL_HOLD: 'Their withdrawals are on hold.',
  PAYMENT_SETUP_IN_PROGRESS:
    'Their payment setup is stuck mid-way. Resolve it first (payment repair), then start the reset again.',
  BANK_CHANGE_IN_PROGRESS: 'They’re changing their bank account right now.',
  RECOVERY_OPEN: 'An account recovery is open.',
  CANNOT_RESET_SELF: 'You can’t reset your own page.',
  ACCOUNT_CHANGED:
    'Your payment setup changed while you were saving. Please add your bank account again.',
  PAGE_NOT_SET_UP: 'This page isn’t set up yet.',
  INTERNAL_ERROR: 'Something went wrong.',
  // Giving slice 2
  GIVING_ROUTE_UNCHANGED: 'The organisation already receives gifts this way.',
  GIVING_ROUTE_UNAVAILABLE: GIVING_ROUTE_COPY.errors.routeUnavailable,
  GIVING_ROUTE_NOT_READY:
    'The organisation’s account with our payment partner isn’t ready for gifts yet.',
  GIVING_ROUTE_SWITCH_PENDING:
    'A change to how gifts reach this organisation is already waiting for approval.',
  // Giving slice 3.
  GIVING_BANK_NAME_MISMATCH:
    'The name on this bank account doesn’t match your organisation’s registered name. Check the account number, or use an account in your organisation’s name.',
  GIVING_REGISTERED_NAME_MISSING:
    'Your organisation’s registered name isn’t on file yet, so the bank can’t be checked. Add it to your verification first.',
  GIVING_BANK_NEEDED: 'Add your organisation’s bank account first.',
  GIVING_WITHDRAW_NOT_ALLOWED:
    'You can’t withdraw for this organisation. Ask an owner.',
  GIVING_SETTLEMENT_NOT_ALLOWED:
    'You can’t change how this organisation is paid. Ask an owner.',
  // Developer webhooks (public API step 5).
  WEBHOOK_ENDPOINT_NOT_FOUND: 'We couldn’t find that webhook endpoint.',
  WEBHOOK_ENDPOINT_LIMIT:
    'You have as many webhook endpoints as your plan allows in this mode. Delete one first.',
  WEBHOOK_URL_REFUSED:
    'Use a public https address. Local, private and internal addresses can’t receive webhooks.',
  WEBHOOK_ENDPOINT_DISABLED:
    'This webhook endpoint is off. Turn it on before resending.',
  // Developer dashboard (public API step 6a).
  API_KEY_NOT_FOUND: 'We couldn’t find that key, or it no longer works.',
  API_KEY_LIMIT:
    'You have as many live keys of this kind as your plan allows. Revoke one you no longer use first.',
  WEBHOOK_TEST_ONLY: 'Test events can only be sent to test endpoints.',
  API_KEY_ROLL_RUNNING:
    'Another key like this one is still in its last 24 hours. Wait for it to stop, revoke it, or roll this key and stop it now.',
  LIVE_KEY_HELD:
    'Your sign-in email changed recently. For your safety, live keys and webhooks can’t be set up or changed for 72 hours after a change.',
  WEBHOOK_TEST_LIMIT:
    'You’ve sent as many test events as you can today. Try again tomorrow.',
  // OAuth apps (public API step 8).
  APP_LIMIT_REACHED:
    'You have as many apps as your plan allows. Delete one you no longer use first.',
  OAUTH_APP_NOT_FOUND: 'We couldn’t find that app.',
  OAUTH_APP_STATE: 'That can’t be done while the app is in this state.',
  OAUTH_APP_HAS_EARNINGS:
    'You can’t delete this app while it has App earnings. Withdraw what’s ready and wait for fees on their way. Once App earnings read ₦0, you can delete it.',
  TIP_INVITE_NOT_FOUND: 'We couldn’t find that invite.',
  TIP_INVITE_CLOSED: 'This invite can’t be used any more.',
  TIP_INVITE_OWN: 'This is the invite you made. Send it to them.',
  TIP_INVITES_FULL:
    'You have as many invites waiting as you can have at one time.',
  TIP_INVITE_NAME_NEEDED: 'Add your name, so they know who it’s from.',
  TIP_INVITES_NOT_ALLOWED: 'Your page can’t use invites right now.',
  GIVING_ORG_HAS_MONEY:
    'Your Giving organisation still has money in it, or on its way. Withdraw it first.',
  // Ops → Developers (public API step 10).
  KEY_ALERT_NOT_FOUND: 'We couldn’t find that alert.',
  DEVELOPER_LIMITS_CONFIRM_REQUIRED:
    'That cuts a limit to less than half. Confirm the big change to go ahead.',
  // App fees (public API step 9).
  APP_FEE_UNAVAILABLE: 'This tip can’t carry an app fee.',
  APP_FEE_TOO_HIGH:
    'That’s above the cap TipMe sets. Lower it to the cap or under.',
  APP_FEE_CAP_NOT_SET:
    'App fees can’t be turned on until the app fee cap is set in Ops → Developers → App fees.',
  APP_FEE_CHANGED: 'The app’s fee changed. Check the new total, then pay.',
  APP_FEE_OWNER_NOT_COLLECT:
    'Move to You collect to add a fee. Ask us from Get help and we’ll move your account.',
  APP_FEE_SANDBOX_NOT_PASSED:
    'In production, app fees can’t be turned on until the sandbox test is recorded as passed in Ops → Developers → App fees.',
  // Tips from abroad (ADR-0018).
  DOLLAR_TIPS_CLOSED:
    'Dollar tips are closed right now. You can still tip in naira.',
  DOLLAR_TIPS_NOT_SET:
    'Dollar tips can’t be turned on until their settings are stored in Ops → Dollar tips.',
  DOLLAR_EXCHANGE_NOT_READY:
    'Dollar tips can’t be turned on where payments are real until exchanging the dollars into naira has been approved there.',
};

/** Body-parser errors use the `http-errors` shape: a numeric status plus `expose` for client errors. */
function exposedClientStatus(exception: unknown): number | undefined {
  if (typeof exception !== 'object' || exception === null) return undefined;
  const { status, expose } = exception as {
    status?: unknown;
    expose?: unknown;
  };
  return typeof status === 'number' &&
    expose === true &&
    status >= 400 &&
    status < 500
    ? status
    : undefined;
}

/** Business outcomes from the PR-005 operations; codes without an entry are internal errors. */
const operationErrors: Partial<
  Record<
    OperationErrorCode,
    { status: number; code: ApiErrorCode; fields?: string[] }
  >
> = {
  IDEMPOTENCY_CONFLICT: { status: 409, code: 'IDEMPOTENCY_CONFLICT' },
  // Live payments hold (spec 2026-12-14): each caller answers its own closed code; this is the
  // fallback so a missed one still reads as closed, never as an internal error.
  LIVE_PAYMENTS_HELD: { status: 409, code: 'TIPPING_NOT_OPEN' },
  STUDIO_DRAFT_STALE: { status: 409, code: 'STUDIO_DRAFT_STALE' },
  STUDIO_DRAFT_INVALID: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['draft'],
  },
  STUDIO_PRO_REQUIRED: { status: 403, code: 'STUDIO_PRO_REQUIRED' },
  STUDIO_IMAGE_LIMIT: { status: 409, code: 'STUDIO_IMAGE_LIMIT' },
  STUDIO_IMAGE_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  QUOTE_EXPIRED: { status: 409, code: 'QUOTE_EXPIRED' },
  QUOTE_ALREADY_USED: { status: 409, code: 'QUOTE_ALREADY_USED' },
  TIP_NOT_PAYABLE: { status: 409, code: 'TIP_NOT_PAYABLE' },
  HANDLE_TAKEN: { status: 409, code: 'HANDLE_TAKEN' },
  HANDLE_CHANGE_PRO_REQUIRED: {
    status: 403,
    code: 'HANDLE_CHANGE_PRO_REQUIRED',
  },
  HANDLE_CHANGE_LIMIT: { status: 409, code: 'HANDLE_CHANGE_LIMIT' },
  ALREADY_HAS_PAGE: { status: 409, code: 'ALREADY_HAS_PAGE' },
  HAS_BALANCE: { status: 409, code: 'HAS_BALANCE' },
  INSUFFICIENT_BALANCE: { status: 409, code: 'INSUFFICIENT_BALANCE' },
  WITHDRAWAL_TOO_SMALL: { status: 409, code: 'WITHDRAWAL_TOO_SMALL' },
  WITHDRAWAL_BELOW_FEE: { status: 409, code: 'WITHDRAWAL_BELOW_FEE' },
  WITHDRAWAL_FEE_CHANGED: { status: 409, code: 'WITHDRAWAL_FEE_CHANGED' },
  WITHDRAWAL_UNAVAILABLE: { status: 409, code: 'WITHDRAWAL_UNAVAILABLE' },
  // You collect (Task 12). A paused page says no reason, to protect the recipient (spec §2.2).
  PAGE_PAUSED: { status: 409, code: 'PAGE_PAUSED' },
  WITHDRAWAL_FIRST_CAP: { status: 409, code: 'WITHDRAWAL_FIRST_CAP' },
  WITHDRAWAL_DAILY_LIMIT: { status: 409, code: 'WITHDRAWAL_DAILY_LIMIT' },
  BUSINESS_DAILY_LIMIT: { status: 409, code: 'BUSINESS_DAILY_LIMIT' },
  NAME_LOCKED: { status: 409, code: 'NAME_LOCKED' },
  NAME_NOT_LOCKED: { status: 409, code: 'NAME_NOT_LOCKED' },
  BANK_RECHECK_LATER: { status: 409, code: 'BANK_RECHECK_LATER' },
  COLLECT_MOVE_HAS_TIPS: { status: 409, code: 'COLLECT_MOVE_HAS_TIPS' },
  COLLECT_MOVE_CANNOT_SEND: { status: 409, code: 'COLLECT_MOVE_CANNOT_SEND' },
  COLLECT_MOVE_UNAVAILABLE: { status: 409, code: 'COLLECT_MOVE_UNAVAILABLE' },
  COLLECT_MOVE_OFFERED: { status: 409, code: 'COLLECT_MOVE_OFFERED' },
  COLLECT_MOVE_ENDED: { status: 409, code: 'COLLECT_MOVE_ENDED' },
  COLLECT_ACTION_REFUSED: { status: 409, code: 'COLLECT_ACTION_REFUSED' },
  COLLECT_EVIDENCE_LATE: { status: 409, code: 'COLLECT_EVIDENCE_LATE' },
  COLLECT_READ_BACK_UNCONFIRMED: {
    status: 409,
    code: 'COLLECT_READ_BACK_UNCONFIRMED',
  },
  WITHDRAWALS_PAUSED: { status: 409, code: 'WITHDRAWALS_PAUSED' },
  WITHDRAWALS_SWITCHED_OFF: { status: 409, code: 'WITHDRAWALS_SWITCHED_OFF' },
  WITHDRAWAL_PIN_NOT_SET: { status: 409, code: 'WITHDRAWAL_PIN_NOT_SET' },
  WITHDRAWAL_PIN_REQUIRED: { status: 409, code: 'WITHDRAWAL_PIN_REQUIRED' },
  WITHDRAWAL_PIN_WRONG: { status: 400, code: 'WITHDRAWAL_PIN_WRONG' },
  WITHDRAWAL_PIN_LOCKED: { status: 409, code: 'WITHDRAWAL_PIN_LOCKED' },
  WITHDRAWAL_PIN_WAIT: { status: 409, code: 'WITHDRAWAL_PIN_WAIT' },
  WITHDRAWAL_PIN_TOO_EASY: { status: 400, code: 'WITHDRAWAL_PIN_TOO_EASY' },
  PAYOUT_SETUP_NEEDED: { status: 409, code: 'PAYOUT_SETUP_NEEDED' },
  PAYOUT_DESTINATION_NEEDED: {
    status: 409,
    code: 'PAYOUT_DESTINATION_NEEDED',
  },
  PAYOUT_DESTINATION_REFUSED: {
    status: 422,
    code: 'PAYOUT_DESTINATION_REFUSED',
  },
  BANK_CHANGE_HELD: { status: 409, code: 'BANK_CHANGE_HELD' },
  PAYOUT_PROVIDER_UNAVAILABLE: {
    status: 503,
    code: 'PAYOUT_PROVIDER_UNAVAILABLE',
  },
  PRO_REQUIRED: { status: 403, code: 'PRO_REQUIRED' },
  QR_DESIGN_PRO_REQUIRED: { status: 403, code: 'QR_DESIGN_PRO_REQUIRED' },
  COVER_DESIGN_PRO_REQUIRED: {
    status: 403,
    code: 'COVER_DESIGN_PRO_REQUIRED',
  },
  THANKS_PRO_REQUIRED: { status: 403, code: 'THANKS_PRO_REQUIRED' },
  SOCIAL_LINK_UNAVAILABLE: { status: 409, code: 'SOCIAL_LINK_UNAVAILABLE' },
  SOCIAL_LINKS_PRO_REQUIRED: {
    status: 403,
    code: 'SOCIAL_LINKS_PRO_REQUIRED',
  },
  PHONE_TAKEN: { status: 409, code: 'PHONE_TAKEN' },
  CODE_INVALID: { status: 400, code: 'CODE_INVALID' },
  CODE_EXPIRED: { status: 400, code: 'CODE_EXPIRED' },
  OWNER_INVITE_CODE_NEEDED: { status: 409, code: 'OWNER_INVITE_CODE_NEEDED' },
  RECOVERY_EMAIL_HELD: { status: 409, code: 'RECOVERY_EMAIL_HELD' },
  OWNER_INVITE_HELD: { status: 409, code: 'OWNER_INVITE_HELD' },
  OWNER_INVITE_OPEN: { status: 409, code: 'OWNER_INVITE_OPEN' },
  ENROLMENT_INVALID: { status: 400, code: 'ENROLMENT_INVALID' },
  PAGE_SUSPENDED: { status: 409, code: 'PAGE_SUSPENDED' },
  ISSUE_RESOLVED: { status: 409, code: 'ISSUE_RESOLVED' },
  ISSUE_OUTCOME_REQUIRED: { status: 422, code: 'ISSUE_OUTCOME_REQUIRED' },
  ISSUE_PAYOUT_UNFINISHED: { status: 409, code: 'ISSUE_PAYOUT_UNFINISHED' },
  ISSUE_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  EMAIL_VERIFICATION_REQUIRED: {
    status: 409,
    code: 'EMAIL_VERIFICATION_REQUIRED',
  },
  MARKET_ENTRY_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  PERMISSION_NOT_HELD: { status: 403, code: 'PERMISSION_NOT_HELD' },
  FRESH_CODE_REQUIRED: { status: 403, code: 'FRESH_CODE_REQUIRED' },
  STAFF_ADMIN_BUSY: { status: 503, code: 'STAFF_ADMIN_BUSY' },
  ISSUE_OWN_ALERT: { status: 403, code: 'ISSUE_OWN_ALERT' },
  APPROVAL_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  APPROVAL_OWN_REQUEST: { status: 403, code: 'APPROVAL_OWN_REQUEST' },
  APPROVAL_NOT_YOURS: { status: 403, code: 'APPROVAL_NOT_YOURS' },
  APPROVAL_SUBJECT: { status: 403, code: 'APPROVAL_SUBJECT' },
  APPROVAL_CLOSED: { status: 409, code: 'APPROVAL_CLOSED' },
  APPROVAL_EXPIRED: { status: 409, code: 'APPROVAL_EXPIRED' },
  APPROVAL_ALREADY_PENDING: { status: 409, code: 'APPROVAL_ALREADY_PENDING' },
  RECOVERY_STAFF_ACCOUNT: { status: 409, code: 'FORBIDDEN' },
  PAYOUT_CHANGED: { status: 409, code: 'PAYOUT_CHANGED' },
  NO_CONFIRMED_TEST: { status: 409, code: 'NO_CONFIRMED_TEST' },
  PROVIDER_NOT_ALLOWED: { status: 409, code: 'PROVIDER_NOT_ALLOWED' },
  PROVIDER_STATUS_UNKNOWN: { status: 503, code: 'DEPENDENCY_UNAVAILABLE' },
  SELF_ACCESS_CHANGE: { status: 403, code: 'SELF_ACCESS_CHANGE' },
  ROLE_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  ROLE_NAME_TAKEN: { status: 409, code: 'ROLE_NAME_TAKEN' },
  USERNAME_BUILT_IN: { status: 409, code: 'USERNAME_BUILT_IN' },
  USERNAME_RESERVED: { status: 409, code: 'USERNAME_RESERVED' },
  USERNAME_HELD_BY_PAGE: { status: 409, code: 'USERNAME_HELD_BY_PAGE' },
  USERNAME_NOT_RESERVED: { status: 404, code: 'USERNAME_NOT_RESERVED' },
  TAKE_BACK_OPEN: { status: 409, code: 'TAKE_BACK_OPEN' },
  TAKE_BACK_NOT_FOUND: { status: 404, code: 'TAKE_BACK_NOT_FOUND' },
  TAKE_BACK_CLOSED: { status: 409, code: 'TAKE_BACK_CLOSED' },
  USERNAME_IN_HOLD: { status: 409, code: 'USERNAME_IN_HOLD' },
  // Referral links (staff): the account, BRM period, referral, code or flag was not found.
  ACCOUNT_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  BRM_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  REFERRAL_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  ALREADY_BRM: { status: 409, code: 'ALREADY_BRM' },
  BRM_ACCOUNT_NOT_FOUND: { status: 404, code: 'BRM_ACCOUNT_NOT_FOUND' },
  CODE_TAKEN: { status: 409, code: 'CODE_TAKEN' },
  HANDOVER_LINK_NOT_FOUND: { status: 404, code: 'HANDOVER_LINK_NOT_FOUND' },
  HANDOVER_ACCOUNT_UNAVAILABLE: {
    status: 409,
    code: 'HANDOVER_ACCOUNT_UNAVAILABLE',
  },
  // Unknown, used, expired or cancelled: one answer; the preview says which, to the code's holder.
  CLAIM_LINK_INVALID: { status: 404, code: 'CLAIM_LINK_INVALID' },
  HANDOVER_STAFF_ACCOUNT: { status: 409, code: 'HANDOVER_STAFF_ACCOUNT' },
  HANDOVER_ACCOUNT_CHANGED: { status: 409, code: 'HANDOVER_ACCOUNT_CHANGED' },
  // Changelog plan (5 Nov 2026), Task 4.3. CHANGELOG_SIGNATURE_INVALID is the ingest PR's (401).
  APPROVAL_NO_APPROVER: { status: 409, code: 'APPROVAL_NO_APPROVER' },
  CHANGELOG_EDITED_ELSEWHERE: {
    status: 409,
    code: 'CHANGELOG_EDITED_ELSEWHERE',
  },
  CHANGELOG_NOT_FOUND: { status: 404, code: 'CHANGELOG_NOT_FOUND' },
  // Staff announcements (14 Nov 2026).
  ANNOUNCEMENT_NOT_FOUND: { status: 404, code: 'ANNOUNCEMENT_NOT_FOUND' },
  ANNOUNCEMENT_EDITED_ELSEWHERE: {
    status: 409,
    code: 'ANNOUNCEMENT_EDITED_ELSEWHERE',
  },
  ANNOUNCEMENT_NOT_DRAFT: { status: 409, code: 'ANNOUNCEMENT_NOT_DRAFT' },
  ANNOUNCEMENT_NO_RECIPIENTS: {
    status: 409,
    code: 'ANNOUNCEMENT_NO_RECIPIENTS',
  },
  ANNOUNCEMENT_EMAIL_NOT_SET_UP: {
    status: 409,
    code: 'ANNOUNCEMENT_EMAIL_NOT_SET_UP',
  },
  // Pro insights (11 Nov 2026).
  CAMPAIGN_LIMIT: { status: 409, code: 'CAMPAIGN_LIMIT' },
  CAMPAIGN_SLUG_TAKEN: { status: 409, code: 'CAMPAIGN_SLUG_TAKEN' },
  CAMPAIGN_SLUG_UNAVAILABLE: {
    status: 409,
    code: 'CAMPAIGN_SLUG_UNAVAILABLE',
  },
  CAMPAIGN_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  CAMPAIGN_PRO_REQUIRED: { status: 403, code: 'CAMPAIGN_PRO_REQUIRED' },
  CAMPAIGN_STOPPED: { status: 409, code: 'CAMPAIGN_STOPPED' },
  CAMPAIGN_HEADLINE_NAME: { status: 422, code: 'CAMPAIGN_HEADLINE_NAME' },
  SUPPORT_TOO_MANY_OPEN: { status: 409, code: 'SUPPORT_TOO_MANY_OPEN' },
  // Paid Pro (ADR-0015).
  PLAN_FEES_CONFIRM_REQUIRED: {
    status: 400,
    code: 'PLAN_FEES_CONFIRM_REQUIRED',
  },
  FEE_WAIVER_CONFIRM_REQUIRED: {
    status: 400,
    code: 'FEE_WAIVER_CONFIRM_REQUIRED',
  },
  PRO_PRICE_NOT_SET: { status: 404, code: 'PRO_PRICE_NOT_SET' },
  PRO_PRICE_CHANGED: { status: 409, code: 'PRO_PRICE_CHANGED' },
  PRO_PURCHASE_OPEN: { status: 409, code: 'PRO_PURCHASE_OPEN' },
  PRO_PAYMENT_IN_REVIEW: { status: 409, code: 'PRO_PAYMENT_IN_REVIEW' },
  PRO_ALREADY_RENEWED: { status: 409, code: 'PRO_ALREADY_RENEWED' },
  // Pro sold in the phone app (ADR-0019).
  PRO_PAID_IN_STORE: { status: 409, code: 'PRO_PAID_IN_STORE' },
  STORE_PURCHASE_NOT_FOUND: { status: 404, code: 'STORE_PURCHASE_NOT_FOUND' },
  STORE_PURCHASE_OTHER_ACCOUNT: {
    status: 409,
    code: 'STORE_PURCHASE_OTHER_ACCOUNT',
  },
  STORE_PURCHASE_PENDING: { status: 409, code: 'STORE_PURCHASE_PENDING' },
  STORE_PURCHASE_ENDED: { status: 409, code: 'STORE_PURCHASE_ENDED' },
  PRO_CHECKOUT_UNAVAILABLE: { status: 503, code: 'PRO_CHECKOUT_UNAVAILABLE' },
  PRO_PURCHASE_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  PRO_BALANCE_REFUSED: { status: 409, code: 'PRO_BALANCE_REFUSED' },
  PRO_REFUND_REFUSED: { status: 409, code: 'PRO_REFUND_REFUSED' },
  SWITCH_NOT_BUILT: { status: 409, code: 'SWITCH_NOT_BUILT' },
  SWITCH_NEEDS_ANOTHER_ON: { status: 409, code: 'SWITCH_NEEDS_ANOTHER_ON' },
  SWITCH_NEEDED_BY_ANOTHER: { status: 409, code: 'SWITCH_NEEDED_BY_ANOTHER' },
  TIP_REFUND_REFUSED: { status: 409, code: 'TIP_REFUND_REFUSED' },
  PRO_AUTO_RENEW_OFF: { status: 404, code: 'PRO_AUTO_RENEW_OFF' },
  PRO_AUTO_RENEW_NEEDS_EMAIL: {
    status: 409,
    code: 'PRO_AUTO_RENEW_NEEDS_EMAIL',
  },
  CHANGELOG_TEXT_NOT_ALLOWED: {
    status: 422,
    code: 'CHANGELOG_TEXT_NOT_ALLOWED',
    fields: ['userText'],
  },
  ROLE_IN_USE: { status: 409, code: 'ROLE_IN_USE' },
  ROLE_PROTECTED: { status: 409, code: 'ROLE_PROTECTED' },
  STAFF_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  STAFF_PROTECTED: { status: 409, code: 'STAFF_PROTECTED' },
  STAFF_CHANGED: { status: 409, code: 'STAFF_CHANGED' },
  LAST_OWNER: { status: 409, code: 'LAST_OWNER' },
  ROLE_HAS_FORMER_HOLDERS: { status: 409, code: 'ROLE_HAS_FORMER_HOLDERS' },
  STAFF_EMAIL_TAKEN: { status: 409, code: 'STAFF_EMAIL_TAKEN' },
  STAFF_NO_EMAIL: { status: 409, code: 'STAFF_NO_EMAIL' },
  STAFF_EMAIL_LOCKED: { status: 409, code: 'STAFF_EMAIL_LOCKED' },
  STAFF_PHONE_LOCKED: { status: 409, code: 'STAFF_PHONE_LOCKED' },
  STAFF_CANNOT_DELETE: { status: 409, code: 'STAFF_CANNOT_DELETE' },
  STAFF_ALREADY_ENROLLED: { status: 409, code: 'STAFF_ALREADY_ENROLLED' },
  NO_PAGE: { status: 404, code: 'NOT_FOUND' },
  // TipMe for businesses. Not a manager reads exactly like an unknown business (rule 2).
  NOT_A_MANAGER: { status: 404, code: 'BUSINESS_NOT_FOUND' },
  BUSINESS_NOT_FOUND: { status: 404, code: 'BUSINESS_NOT_FOUND' },
  NO_MEMBERSHIP: { status: 404, code: 'NOT_FOUND' },
  INVITATION_INVALID: { status: 404, code: 'INVITATION_INVALID' },
  INVITEE_UNAVAILABLE: { status: 404, code: 'INVITEE_UNAVAILABLE' },
  NOTE_NOT_OPEN: { status: 404, code: 'NOTE_NOT_OPEN' },
  BUSINESS_SLUG_TAKEN: { status: 409, code: 'BUSINESS_SLUG_TAKEN' },
  LOCATION_SLUG_TAKEN: { status: 409, code: 'LOCATION_SLUG_TAKEN' },
  SLUG_LOCKED: { status: 409, code: 'SLUG_LOCKED' },
  BUSINESS_NAME_LOCKED: { status: 409, code: 'BUSINESS_NAME_LOCKED' },
  BUSINESS_NAME_WAITING: { status: 409, code: 'BUSINESS_NAME_WAITING' },
  BUSINESS_NAME_LIMIT: { status: 409, code: 'BUSINESS_NAME_LIMIT' },
  // TipMe Giving (Task 3). Not an admin reads exactly like an unknown organisation.
  NOT_A_GIVING_ADMIN: { status: 404, code: 'GIVING_ORGANISATION_NOT_FOUND' },
  GIVING_ORGANISATION_NOT_FOUND: {
    status: 404,
    code: 'GIVING_ORGANISATION_NOT_FOUND',
  },
  GIVING_SLUG_TAKEN: { status: 409, code: 'GIVING_SLUG_TAKEN' },
  GIVING_SLUG_RESERVED: { status: 409, code: 'GIVING_SLUG_RESERVED' },
  GIVING_SLUG_LOCKED: { status: 409, code: 'GIVING_SLUG_LOCKED' },
  GIVING_NAME_LOCKED: { status: 409, code: 'GIVING_NAME_LOCKED' },
  GIVING_TYPE_LOCKED: { status: 409, code: 'GIVING_TYPE_LOCKED' },
  GIVING_QUICK_PICK_TOO_SMALL: {
    status: 400,
    code: 'GIVING_QUICK_PICK_TOO_SMALL',
    fields: ['quickPicksMinor'],
  },
  // Task 4: a plan's limit or a Pro role is a state to change, not bad input.
  GIVING_ADMIN_LIMIT: { status: 409, code: 'GIVING_ADMIN_LIMIT' },
  GIVING_PRO_REQUIRED: { status: 409, code: 'GIVING_PRO_REQUIRED' },
  GIVING_OWNER_REQUIRED: { status: 409, code: 'GIVING_OWNER_REQUIRED' },
  // As BUSINESS_NOT_VERIFIED for a suspended business: TipMe's pause, not the caller's input.
  GIVING_ORGANISATION_SUSPENDED: {
    status: 403,
    code: 'GIVING_ORGANISATION_SUSPENDED',
  },
  // A closed branch, or branches not in force (Pro with branches on).
  GIVING_BRANCH_UNAVAILABLE: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['branchId'],
  },
  // Task 5: the documents and details a submission needs, and what staff may decide when.
  GIVING_DOCUMENTS_MISSING: { status: 409, code: 'GIVING_DOCUMENTS_MISSING' },
  GIVING_DETAILS_MISSING: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['registeredName', 'contactPerson'],
  },
  GIVING_DOCUMENT_LIMIT: { status: 409, code: 'GIVING_DOCUMENT_LIMIT' },
  GIVING_DOCUMENT_NOT_FOUND: { status: 404, code: 'GIVING_DOCUMENT_NOT_FOUND' },
  GIVING_VERIFICATION_CLOSED: {
    status: 409,
    code: 'GIVING_VERIFICATION_CLOSED',
  },
  GIVING_NOT_WAITING: { status: 409, code: 'GIVING_NOT_WAITING' },
  GIVING_NOT_VERIFIED: { status: 409, code: 'GIVING_NOT_VERIFIED' },
  // Task 16: the Giving settings' largest gift (ops), under the minimum or not whole naira.
  GIVING_MAX_GIFT_INVALID: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['maxGiftMinor'],
  },
  // Task 6: categories.
  GIVING_CATEGORY_LIMIT: { status: 409, code: 'GIVING_CATEGORY_LIMIT' },
  GIVING_CATEGORY_HAS_GIFTS: { status: 409, code: 'GIVING_CATEGORY_HAS_GIFTS' },
  GIVING_CATEGORY_NOT_FOUND: { status: 404, code: 'GIVING_CATEGORY_NOT_FOUND' },
  GIVING_BRANCH_NOT_FOUND: { status: 404, code: 'GIVING_BRANCH_NOT_FOUND' },
  GIVING_PRO_NOT_FOR_SALE: { status: 409, code: 'GIVING_PRO_NOT_FOR_SALE' },
  // Task 18: starting a gift. Not taking gifts is the organisation's state, not bad input.
  GIVING_NOT_TAKING_GIFTS: { status: 409, code: 'GIVING_NOT_TAKING_GIFTS' },
  GIVING_AMOUNT_TOO_SMALL: {
    status: 400,
    code: 'GIVING_AMOUNT_TOO_SMALL',
    fields: ['amountMinor'],
  },
  GIVING_AMOUNT_TOO_LARGE: {
    status: 400,
    code: 'GIVING_AMOUNT_TOO_LARGE',
    fields: ['amountMinor'],
  },
  GIVING_NAME_NOT_ASKED: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['name'],
  },
  GIVING_PURPOSE_NOT_ASKED: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['purposeNote'],
  },
  // No money flow is chosen for this copy's payment partner (O1, G-R20): ours, not the giver's.
  GIVING_COLLECTION_NOT_CHOSEN: {
    status: 503,
    code: 'GIVING_COLLECTION_NOT_CHOSEN',
  },
  // Task 19 (as WITHDRAWAL_FEE_CHANGED): the summary's total is stale; nothing was stored.
  GIVING_TOTAL_CHANGED: {
    status: 409,
    code: 'GIVING_TOTAL_CHANGED',
    fields: ['totalMinor'],
  },
  GIFT_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  GIFT_NOT_PAYABLE: { status: 409, code: 'GIFT_NOT_PAYABLE' },
  ALREADY_A_MEMBER: { status: 409, code: 'ALREADY_A_MEMBER' },
  BUSINESS_LAST_OWNER: { status: 409, code: 'BUSINESS_LAST_OWNER' },
  INVITATIONS_BLOCKED: { status: 409, code: 'INVITATIONS_BLOCKED' },
  // Accepting needs a live page (owner's answer Q1): a state to fix, not bad input.
  MEMBER_NOT_TIPPABLE: { status: 409, code: 'MEMBER_NOT_TIPPABLE' },
  OWNER_REQUIRED: { status: 403, code: 'OWNER_REQUIRED' },
  BUSINESS_NOT_VERIFIED: { status: 403, code: 'BUSINESS_NOT_VERIFIED' },
  BUSINESS_SUSPENDED: { status: 409, code: 'BUSINESS_SUSPENDED' },
  OWNER_REMOVAL_NEEDS_TIPME: { status: 403, code: 'OWNER_REMOVAL_NEEDS_TIPME' },
  // Business Pro (plan Task A4): a state to change (a plan, a seat), not bad input.
  BUSINESS_STAFF_LIMIT: { status: 409, code: 'BUSINESS_STAFF_LIMIT' },
  BUSINESS_PRO_REQUIRED: { status: 403, code: 'BUSINESS_PRO_REQUIRED' },
  BUSINESS_LOCATION_LIMIT: { status: 409, code: 'BUSINESS_LOCATION_LIMIT' },
  TIPS_PAUSED_HERE: { status: 409, code: 'TIPS_PAUSED_HERE' },
  FREE_CHOICE_INVALID: { status: 400, code: 'FREE_CHOICE_INVALID' },
  FREE_CHOICE_WAIT: { status: 409, code: 'FREE_CHOICE_WAIT' },
  FREE_LIMITS_NOT_NEEDED: { status: 409, code: 'FREE_LIMITS_NOT_NEEDED' },
  // Business release 2 (R2-0).
  SHARE_NOT_ALLOWED: { status: 409, code: 'SHARE_NOT_ALLOWED' },
  SHARE_CHANGE_TOO_SOON: { status: 409, code: 'SHARE_CHANGE_TOO_SOON' },
  SHARE_NOT_OPEN: { status: 404, code: 'SHARE_NOT_OPEN' },
  TEAM_NOBODY_ON_SHIFT: { status: 409, code: 'TEAM_NOBODY_ON_SHIFT' },
  CARD_NOT_FOUND: { status: 404, code: 'CARD_NOT_FOUND' },
  BALANCE_BELOW_ZERO: { status: 409, code: 'BALANCE_BELOW_ZERO' },
  TIP_NOT_REVERSIBLE: { status: 409, code: 'TIP_NOT_REVERSIBLE' },
  // Account reset (plan 2026-11-27, Task 2; P-10: the codes it reuses keep their statuses).
  PAYMENT_IN_PROGRESS: { status: 409, code: 'PAYMENT_IN_PROGRESS' },
  PAYOUT_IN_PROGRESS: { status: 409, code: 'PAYOUT_IN_PROGRESS' },
  SHARE_IN_PROGRESS: { status: 409, code: 'SHARE_IN_PROGRESS' },
  PRO_PAYMENT_IN_PROGRESS: { status: 409, code: 'PRO_PAYMENT_IN_PROGRESS' },
  WITHDRAWAL_HOLD: { status: 409, code: 'WITHDRAWAL_HOLD' },
  PAYMENT_SETUP_IN_PROGRESS: {
    status: 409,
    code: 'PAYMENT_SETUP_IN_PROGRESS',
  },
  BANK_CHANGE_IN_PROGRESS: { status: 409, code: 'BANK_CHANGE_IN_PROGRESS' },
  RECOVERY_OPEN: { status: 409, code: 'RECOVERY_OPEN' },
  CANNOT_RESET_SELF: { status: 403, code: 'CANNOT_RESET_SELF' },
  ACCOUNT_CHANGED: { status: 409, code: 'ACCOUNT_CHANGED' },
  PAGE_NOT_SET_UP: { status: 404, code: 'PAGE_NOT_SET_UP' },
  NOTE_TEXT_REFUSED: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['body'],
  },
  PROFILE_NOT_FOUND: { status: 404, code: 'PROFILE_NOT_FOUND' },
  QUOTE_NOT_FOUND: { status: 404, code: 'NOT_FOUND' },
  AMOUNT_OUT_OF_RANGE: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['amountMinor'],
  },
  INVALID_INPUT: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['message'],
  },
  INVALID_TIP_PRESETS: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['presetsMinor'],
  },
  INVALID_TIP_MINIMUM: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['minMinor'],
  },
  // The starting amount ("Make it yours") is not one of the page's own presets.
  INVALID_TIP_START: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['startMinor'],
  },
  // The thank-you line (PUT /v1/me/thanks): its own code, as INVALID_INPUT points at `message`.
  INVALID_THANKS_LINE: {
    status: 400,
    code: 'VALIDATION_FAILED',
    fields: ['line'],
  },
  // Giving slice 2
  GIVING_ROUTE_UNCHANGED: { status: 409, code: 'GIVING_ROUTE_UNCHANGED' },
  GIVING_ROUTE_UNAVAILABLE: { status: 409, code: 'GIVING_ROUTE_UNAVAILABLE' },
  GIVING_ROUTE_NOT_READY: { status: 409, code: 'GIVING_ROUTE_NOT_READY' },
  GIVING_ROUTE_SWITCH_PENDING: {
    status: 409,
    code: 'GIVING_ROUTE_SWITCH_PENDING',
  },
  // Giving slice 3: a bank or withdrawal state to fix (409), or a role that may not (403).
  GIVING_BANK_NAME_MISMATCH: { status: 409, code: 'GIVING_BANK_NAME_MISMATCH' },
  GIVING_REGISTERED_NAME_MISSING: {
    status: 409,
    code: 'GIVING_REGISTERED_NAME_MISSING',
  },
  GIVING_BANK_NEEDED: { status: 409, code: 'GIVING_BANK_NEEDED' },
  GIVING_WITHDRAW_NOT_ALLOWED: {
    status: 403,
    code: 'GIVING_WITHDRAW_NOT_ALLOWED',
  },
  GIVING_SETTLEMENT_NOT_ALLOWED: {
    status: 403,
    code: 'GIVING_SETTLEMENT_NOT_ALLOWED',
  },
  // Developer webhooks (public API step 5).
  WEBHOOK_ENDPOINT_NOT_FOUND: {
    status: 404,
    code: 'WEBHOOK_ENDPOINT_NOT_FOUND',
  },
  WEBHOOK_ENDPOINT_LIMIT: { status: 409, code: 'WEBHOOK_ENDPOINT_LIMIT' },
  WEBHOOK_ENDPOINT_DISABLED: { status: 409, code: 'WEBHOOK_ENDPOINT_DISABLED' },
  // Developer dashboard (public API step 6a).
  KEY_LIMIT_REACHED: { status: 409, code: 'API_KEY_LIMIT' },
  API_KEY_NOT_FOUND: { status: 404, code: 'API_KEY_NOT_FOUND' },
  WEBHOOK_TEST_ONLY: { status: 409, code: 'WEBHOOK_TEST_ONLY' },
  API_KEY_ROLL_RUNNING: { status: 409, code: 'API_KEY_ROLL_RUNNING' },
  LIVE_KEY_HELD: { status: 409, code: 'LIVE_KEY_HELD' },
  CODE_LOCKED: { status: 429, code: 'SIGN_IN_LOCKED' },
  WEBHOOK_TEST_LIMIT: { status: 429, code: 'WEBHOOK_TEST_LIMIT' },
  // OAuth apps (public API step 8).
  APP_LIMIT_REACHED: { status: 403, code: 'APP_LIMIT_REACHED' },
  OAUTH_APP_NOT_FOUND: { status: 404, code: 'OAUTH_APP_NOT_FOUND' },
  OAUTH_APP_STATE: { status: 409, code: 'OAUTH_APP_STATE' },
  OAUTH_APP_HAS_EARNINGS: { status: 409, code: 'OAUTH_APP_HAS_EARNINGS' },
  GIVING_ORG_HAS_MONEY: { status: 409, code: 'GIVING_ORG_HAS_MONEY' },
  // Invites to get a tip (28 Dec 2026).
  TIP_INVITE_NOT_FOUND: { status: 404, code: 'TIP_INVITE_NOT_FOUND' },
  TIP_INVITE_CLOSED: { status: 409, code: 'TIP_INVITE_CLOSED' },
  TIP_INVITE_OWN: { status: 409, code: 'TIP_INVITE_OWN' },
  TIP_INVITES_FULL: { status: 409, code: 'TIP_INVITES_FULL' },
  TIP_INVITE_NAME_NEEDED: { status: 400, code: 'TIP_INVITE_NAME_NEEDED' },
  TIP_INVITES_NOT_ALLOWED: { status: 403, code: 'TIP_INVITES_NOT_ALLOWED' },
  // Ops → Developers (public API step 10).
  DEVELOPER_LIMITS_CONFIRM_REQUIRED: {
    status: 400,
    code: 'DEVELOPER_LIMITS_CONFIRM_REQUIRED',
  },
  // App fees (public API step 9).
  APP_FEE_UNAVAILABLE: { status: 422, code: 'APP_FEE_UNAVAILABLE' },
  APP_FEE_TOO_HIGH: { status: 422, code: 'APP_FEE_TOO_HIGH' },
  APP_FEE_OWNER_NOT_COLLECT: { status: 422, code: 'APP_FEE_OWNER_NOT_COLLECT' },
  APP_FEE_CAP_NOT_SET: { status: 409, code: 'APP_FEE_CAP_NOT_SET' },
  APP_FEE_SANDBOX_NOT_PASSED: {
    status: 409,
    code: 'APP_FEE_SANDBOX_NOT_PASSED',
  },
  // Tips from abroad (ADR-0018).
  DOLLAR_TIPS_CLOSED: { status: 409, code: 'DOLLAR_TIPS_CLOSED' },
  DOLLAR_TIPS_NOT_SET: { status: 409, code: 'DOLLAR_TIPS_NOT_SET' },
  DOLLAR_EXCHANGE_NOT_READY: { status: 409, code: 'DOLLAR_EXCHANGE_NOT_READY' },
};

function classify(exception: unknown): {
  status: number;
  code: ApiErrorCode;
  fields?: string[];
} {
  if (exception instanceof CodedHttpException)
    return { status: exception.getStatus(), code: exception.code };
  if (exception instanceof OperationError) {
    // Spec 2026-12-05 §4.5: the one-person close refused for a shared bank account, said as its own
    // answer so the Ops screen can point staff to the two-person clear.
    if (
      exception.code === 'INVALID_INPUT' &&
      exception.detail === 'use_same_bank_clear'
    )
      return { status: 409, code: 'ISSUE_SAME_BANK_CLEAR' };
    // Spec 2026-12-09 §3.4: likewise a bank-name review, decided only from You collect → Bank names.
    if (
      exception.code === 'INVALID_INPUT' &&
      exception.detail === 'use_bank_name_decide'
    )
      return { status: 409, code: 'ISSUE_BANK_NAME_DECIDE' };
    // ADR-0030: and a business's new name, decided on the business's own page.
    if (
      exception.code === 'INVALID_INPUT' &&
      exception.detail === 'use_business_name_decide'
    )
      return { status: 409, code: 'ISSUE_BUSINESS_NAME_DECIDE' };
    const mapped = operationErrors[exception.code];
    if (mapped) return mapped;
    return { status: 500, code: 'INTERNAL_ERROR' };
  }
  if (
    exception instanceof PersistenceError &&
    isRetryablePersistenceError(exception)
  ) {
    return { status: 503, code: 'DEPENDENCY_UNAVAILABLE' };
  }
  if (exception instanceof DependencyUnavailableError) {
    return { status: 503, code: 'DEPENDENCY_UNAVAILABLE' };
  }
  // A read outside `guarded` that hit the same wall: still a retryable answer, not a 500.
  if (isDatabaseAvailabilityFailure(exception)) {
    return { status: 503, code: 'DEPENDENCY_UNAVAILABLE' };
  }
  const status =
    exception instanceof HttpException
      ? exception.getStatus()
      : exposedClientStatus(exception);
  if (status === undefined) return { status: 500, code: 'INTERNAL_ERROR' };
  if (status === 401) return { status, code: 'UNAUTHORIZED' };
  if (status === 404) return { status, code: 'NOT_FOUND' };
  if (status === 405) return { status, code: 'METHOD_NOT_ALLOWED' };
  if (status === 413) return { status, code: 'PAYLOAD_TOO_LARGE' };
  if (status === 429) return { status, code: 'RATE_LIMITED' };
  if (status === 503) return { status, code: 'DEPENDENCY_UNAVAILABLE' };
  if (status >= 400 && status < 500)
    return { status, code: 'VALIDATION_FAILED' };
  return { status: 500, code: 'INTERNAL_ERROR' };
}

const TEXT_PROBLEMS: readonly ChangelogTextProblem[] = [
  'provider_name',
  'regulatory_claim',
  'too_long',
  'link_host',
];
// The user text's names, and (public API step 13) the developer note's with a developer_ prefix.
const CHANGELOG_PROBLEMS: ReadonlySet<string> = new Set([
  ...TEXT_PROBLEMS,
  ...TEXT_PROBLEMS.map((name) => `developer_${name}`),
]);

/**
 * Why a changelog text can't be shown, for the field: the problem names, comma-separated. The one
 * OperationError detail an answer carries, so it is re-checked here against the fixed names.
 */
function changelogProblemsOf(exception: unknown): string | undefined {
  if (
    !(exception instanceof OperationError) ||
    exception.code !== 'CHANGELOG_TEXT_NOT_ALLOWED' ||
    !exception.detail
  )
    return undefined;
  const names = exception.detail.split(',');
  return names.every((name) => CHANGELOG_PROBLEMS.has(name))
    ? names.join(',')
    : undefined;
}

/**
 * The withdrawal limits' words with the limit in force (spec §10: "New accounts can withdraw up to
 * {amount} the first time."). The limit is the one OperationError detail these carry, the admin
 * setting the refusal was decided on, re-checked here as whole minor units before it is shown.
 */
function withdrawalLimitMessage(exception: unknown): string | undefined {
  if (
    !(exception instanceof OperationError) ||
    !exception.detail ||
    !/^[1-9][0-9]{0,14}$/.test(exception.detail)
  )
    return undefined;
  const amount = wholeNgn(BigInt(exception.detail));
  if (exception.code === 'WITHDRAWAL_FIRST_CAP')
    return `New accounts can withdraw up to ${amount} the first time.`;
  if (exception.code === 'WITHDRAWAL_DAILY_LIMIT')
    return `New accounts can withdraw up to ${amount} a day.`;
  if (exception.code === 'BUSINESS_DAILY_LIMIT')
    return `This business can withdraw up to ${amount} a day.`;
  return undefined;
}

/**
 * What a withdrawal PIN refusal adds (ADR-0017): the tries left, in words too, or when withdrawals
 * open; when an owner can next change who takes tips or invite an owner; and when an open owner
 * invitation ends. Each comes as the OperationError's detail,
 * re-checked here before it is sent.
 */
function refusalDetails(
  exception: unknown,
): Partial<ApiErrorResponse['error']> {
  if (!(exception instanceof OperationError) || !exception.detail) return {};
  const { code, detail } = exception;
  if (code === 'WITHDRAWAL_PIN_WRONG' && /^[1-9]$/.test(detail))
    return {
      triesLeft: Number(detail),
      message: `${messages.WITHDRAWAL_PIN_WRONG} ${detail === '1' ? '1 try' : `${detail} tries`} left.`,
    };
  if (
    (code === 'WITHDRAWAL_PIN_WAIT' ||
      code === 'FREE_CHOICE_WAIT' ||
      code === 'RECOVERY_EMAIL_HELD' ||
      code === 'OWNER_INVITE_HELD' ||
      code === 'OWNER_INVITE_OPEN') &&
    /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(detail)
  )
    return { availableFrom: detail };
  return {};
}

/** Fixed words and codes only: what the next person needs to tell one 503 from another. */
function dependencyFields(failure: DatabaseFailure | null) {
  if (!failure) return { cause: 'not_database' };
  return {
    cause: failure.kind,
    ...(failure.sqlState ? { sql_state: failure.sqlState } : {}),
    ...(failure.errno ? { errno: failure.errno } : {}),
    ...(failure.causeName ? { cause_name: failure.causeName } : {}),
  };
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly logger: Logger,
    private readonly reporter?: ErrorReporter,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, code, fields } = classify(exception);
    const reference = referenceOf(response);
    if (status >= 500 && code === 'INTERNAL_ERROR') {
      // Name only: messages and stacks can contain request data.
      this.logger.error({
        event: 'http.error',
        error: exception instanceof Error ? exception.name : typeof exception,
        reference,
      });
      // The route pattern, never the URL (it can carry identifiers or query values).
      const route = host
        .switchToHttp()
        .getRequest<{ route?: { path?: string } }>().route?.path;
      this.reporter?.capture(exception, {
        ...(route ? { route } : {}),
        traceId: reference,
      });
    }
    if (code === 'DEPENDENCY_UNAVAILABLE') {
      const route = host
        .switchToHttp()
        .getRequest<{ route?: { path?: string } }>().route?.path;
      const failure = databaseFailureOf(exception);
      this.logger.warn({
        event: 'http.dependency_unavailable',
        ...dependencyFields(failure),
        ...(route ? { route } : {}),
        reference,
      });
      // A database failure rebuilt from its fixed words, so the driver's message can't travel.
      if (failure)
        this.reporter?.capture(
          new PersistenceError(failure.sqlState, failure),
          { ...(route ? { route } : {}), traceId: reference },
        );
    }
    const body: ApiErrorResponse = {
      error: { code, message: messages[code], reference },
    };
    if (exception instanceof ValidationFailedException)
      body.error.fields = exception.fields;
    else if (fields) body.error.fields = fields;
    if (exception instanceof CodedHttpException && exception.reason)
      body.error.reason = exception.reason;
    // The person's own draft, checked by the server: what the editor lists with its fixes.
    if (exception instanceof StudioCheckFailedException)
      body.error.issues = exception.issues;
    if (exception instanceof FeeWaiverConfirmException)
      body.error.costEstimateMinor = exception.costEstimateMinor;
    if (
      exception instanceof LiveKeyHeldException ||
      exception instanceof WithdrawalPinHeldException
    )
      body.error.availableFrom = exception.availableFrom;
    if (exception instanceof CodeWaitException)
      body.error.retryAfterSeconds = exception.retryAfterSeconds;
    if (exception instanceof GiftTotalChangedException) {
      body.error.giverTotalMinor = exception.giverTotalMinor;
      body.error.fields = ['totalMinor'];
    }
    const limit = withdrawalLimitMessage(exception);
    if (limit) body.error.message = limit;
    Object.assign(body.error, refusalDetails(exception));
    const problems = changelogProblemsOf(exception);
    if (problems) body.error.reason = problems;
    if (
      exception instanceof RateLimitedException ||
      (exception instanceof CodedHttpException && exception.retryAfterSeconds)
    )
      response.setHeader('Retry-After', String(exception.retryAfterSeconds));
    response.status(status).json(body);
  }
}
