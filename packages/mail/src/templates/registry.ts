import { ZodError } from 'zod';
import type { MailContext, MailType, RenderedMail } from './define.js';
import {
  emailChangedNotice,
  newSignInNotice,
  recoveryCancelledNotice,
  recoveryCompletedNotice,
  recoveryEmailSetNotice,
  recoveryStartedNotice,
  welcome,
} from './types/account-notices.js';
import {
  accountCloseCode,
  businessOwnerInviteCode,
  emailChangeApprovalCode,
  emailChangeCode,
  payoutDestinationCode,
  recoveryChangeCode,
  recoveryCode,
  recoveryEmailCode,
  recoveryNewEmailCode,
  signInCode,
} from './types/sign-in-code.js';
import {
  accountDeletedNotice,
  disputeHold,
  milestone,
  pagePaused,
  pageImageRemoved,
  pageRestored,
  paymentAccountActionNeeded,
  paymentAccountReady,
  staffAccessNotice,
  tipReversed,
  withdrawalFailed,
  withdrawalPaid,
} from './types/account-events.js';
import { businessInvitation } from './types/business-invitation.js';
import { businessNameDecided } from './types/business-name.js';
import { collectMoveDone, collectMoveOffer } from './types/collect-move.js';
import { businessOwnerChange } from './types/business-owner-change.js';
import {
  giftReceipt,
  givingAdminInvitation,
  givingFirstGift,
  givingProEnded,
  givingProGraceStarted,
  givingProReceipt,
  givingProReminder,
  givingVerificationOutcome,
  givingWeeklySummary,
} from './types/giving.js';
import { givingRouteSwitched } from './types/giving-route.js';
import {
  startFinishPage,
  startFirstTipIdeas,
  startGoOnline,
  startNextTip,
  startSharePage,
} from './types/getting-started.js';
import { emailVerificationLink } from './types/email-verification-link.js';
import { givingWithdrawalCode } from './types/giving-withdrawal-code.js';
import {
  givingWithdrawalFailed,
  givingWithdrawalPaid,
} from './types/giving-withdrawal-outcome.js';
import { payoutDestinationChanged } from './types/payout-destination-changed.js';
import {
  accountResetConfirm,
  accountResetDone,
} from './types/account-reset.js';
import { phoneChangeWarning } from './types/phone-change-warning.js';
import { providerTest } from './types/provider-test.js';
import { recoveryLink } from './types/recovery-link.js';
import { shareProposed } from './types/share-proposed.js';
import {
  staffActedAlone,
  staffFreezeReleased,
  staffApprovalOutcome,
  staffApprovalPending,
  staffLastApproverRemoved,
  staffInvitation,
  staffInvitationDeclined,
} from './types/staff-invitation.js';
import {
  proEnded,
  proReceipt,
  proGraceStarted,
  proRenewalFailed,
  proRenewalReminder,
} from './types/pro-notices.js';
import {
  businessFreeLimitStarting,
  businessProEnded,
  businessProPriceNotice,
  businessProReceipt,
  businessProReminder,
  businessProRenewalFailed,
  businessTipsNotPausing,
  businessTipsPaused,
  businessTipsPausing,
  businessTipsResumed,
} from './types/business-pro-notices.js';
import { tipInviteReady } from './types/tip-invite.js';
import { tipReceived } from './types/tip-received.js';
import { collectReminder } from './types/collect-reminder.js';
import { collectPagePaused } from './types/collect-page-paused.js';
import { collectVerified } from './types/collect-verified.js';
import { collectReserveAlert } from './types/collect-reserve.js';
import { collectNameRecheck } from './types/collect-name-recheck.js';
import { collectBankReview } from './types/collect-bank-review.js';
import { collectBankRefused } from './types/collect-bank-refused.js';
import { payoutBankRejected } from './types/payout-bank-rejected.js';
import {
  usernameTakeBackCancelled,
  usernameTakeBackDone,
  usernameTakeBackNotice,
  usernameTakeBackReminder,
  usernameAssigned,
} from './types/username-take-back.js';
import {
  referralBrmEnded,
  referralBrmMade,
  referralSummary,
} from './types/referrals.js';
import { weeklyReport } from './types/weekly-report.js';
import {
  accountantReportReady,
  businessAccountantCode,
} from './types/business-accountant.js';
import { businessReportReady } from './types/business-report.js';
import { monthlyRecap } from './types/monthly-recap.js';
import {
  announcement,
  memberUpdate,
  serviceNotice,
} from './types/announcement.js';
import { webhookEndpointDisabled } from './types/webhook-endpoint-disabled.js';
import { developerLiveKeyCode } from './types/developer-live-key-code.js';
import { apiKeyUsedInBrowser } from './types/api-key-used-in-browser.js';
import {
  withdrawalPinChanged,
  withdrawalPinCode,
  withdrawalPinLocked,
} from './types/withdrawal-pin.js';
import { browserUnlockCode } from './types/browser-lock.js';
import { developerLiveKeyMade } from './types/developer-live-key-made.js';
import { developerAppReview } from './types/developer-app-review.js';
import { apiKeyLeaked } from './types/api-key-leaked.js';
import { apiKeyRevokedByStaff } from './types/api-key-revoked-by-staff.js';

// Heterogeneous registry: each entry checks its own data with its schema before rendering.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const MAIL_TYPES: Record<string, MailType<any>> = Object.fromEntries(
  [
    tipReceived,
    collectReminder,
    collectPagePaused,
    collectVerified,
    collectReserveAlert,
    collectNameRecheck,
    collectBankReview,
    collectBankRefused,
    payoutBankRejected,
    proRenewalReminder,
    proGraceStarted,
    proEnded,
    proReceipt,
    proRenewalFailed,
    businessProReceipt,
    businessProReminder,
    businessProRenewalFailed,
    businessProEnded,
    businessProPriceNotice,
    businessFreeLimitStarting,
    businessTipsNotPausing,
    businessTipsPaused,
    businessTipsPausing,
    businessTipsResumed,
    weeklyReport,
    monthlyRecap,
    businessReportReady,
    accountantReportReady,
    businessAccountantCode,
    emailVerificationLink,
    recoveryLink,
    staffInvitation,
    staffInvitationDeclined,
    staffActedAlone,
    staffFreezeReleased,
    staffApprovalOutcome,
    staffApprovalPending,
    staffLastApproverRemoved,
    phoneChangeWarning,
    accountResetConfirm,
    accountResetDone,
    providerTest,
    signInCode,
    emailChangeCode,
    emailChangeApprovalCode,
    payoutDestinationCode,
    accountCloseCode,
    businessOwnerInviteCode,
    payoutDestinationChanged,
    welcome,
    newSignInNotice,
    emailChangedNotice,
    recoveryEmailCode,
    recoveryChangeCode,
    recoveryCode,
    recoveryNewEmailCode,
    recoveryEmailSetNotice,
    recoveryStartedNotice,
    recoveryCancelledNotice,
    recoveryCompletedNotice,
    staffAccessNotice,
    accountDeletedNotice,
    paymentAccountReady,
    paymentAccountActionNeeded,
    pagePaused,
    pageImageRemoved,
    pageRestored,
    withdrawalPaid,
    withdrawalFailed,
    tipReversed,
    disputeHold,
    milestone,
    usernameTakeBackNotice,
    usernameTakeBackReminder,
    usernameTakeBackDone,
    usernameTakeBackCancelled,
    usernameAssigned,
    businessInvitation,
    businessOwnerChange,
    businessNameDecided,
    collectMoveOffer,
    collectMoveDone,
    givingAdminInvitation,
    givingVerificationOutcome,
    giftReceipt,
    givingFirstGift,
    givingProReminder,
    givingProGraceStarted,
    givingProEnded,
    givingProReceipt,
    givingWeeklySummary,
    givingRouteSwitched,
    shareProposed,
    referralBrmMade,
    referralBrmEnded,
    referralSummary,
    announcement,
    serviceNotice,
    memberUpdate,
    tipInviteReady,
    startFinishPage,
    startGoOnline,
    startSharePage,
    startFirstTipIdeas,
    startNextTip,
    givingWithdrawalCode,
    givingWithdrawalPaid,
    givingWithdrawalFailed,
    webhookEndpointDisabled,
    developerLiveKeyCode,
    apiKeyUsedInBrowser,
    developerLiveKeyMade,
    withdrawalPinCode,
    browserUnlockCode,
    withdrawalPinChanged,
    withdrawalPinLocked,
    developerAppReview,
    apiKeyLeaked,
    apiKeyRevokedByStaff,
  ].map((type) => [type.id, type]),
);

/** Validates, renders, and makes the stored snapshot (none for security mail). */
export function renderMail(
  typeId: string,
  data: unknown,
  ctx: MailContext,
): RenderedMail & { snapshot: RenderedMail | null } {
  const type = MAIL_TYPES[typeId];
  if (!type)
    throw new ZodError([
      {
        code: 'custom',
        message: `Unknown mail type ${typeId}`,
        path: ['type'],
        input: typeId,
      },
    ]);
  const parsed: unknown = type.schema.parse(data);
  const rendered = type.render(parsed, { ...ctx, redact: false });
  const snapshot =
    type.category === 'security'
      ? null
      : type.render(parsed, { ...ctx, redact: true });
  return { ...rendered, snapshot };
}
