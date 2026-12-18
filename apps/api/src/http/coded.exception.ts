import { HttpException } from '@nestjs/common';
import type { ApiErrorCode, StudioIssue } from '@tipme/contracts';

/** An HTTP error with a specific public code (the filter keeps its fixed message). */
export class CodedHttpException extends HttpException {
  constructor(
    status: number,
    readonly code: ApiErrorCode,
    /** A fixed code to add to the response, never request data. */
    readonly reason?: string,
    /** Sent as Retry-After, in seconds. */
    readonly retryAfterSeconds?: number,
  ) {
    super(code, status);
  }
}

/** 422 STUDIO_DESIGN_CHECK_FAILED, carrying the server's design check issues to the editor. */
export class StudioCheckFailedException extends CodedHttpException {
  constructor(readonly issues: StudioIssue[]) {
    super(422, 'STUDIO_DESIGN_CHECK_FAILED');
  }
}

/**
 * 409 GIVING_TOTAL_CHANGED with what the gift costs the giver now, so the summary shows the new total
 * and the next Give sends it (Task 19), rather than the giver going round on a stale one.
 */
export class GiftTotalChangedException extends CodedHttpException {
  constructor(readonly giverTotalMinor: string) {
    super(409, 'GIVING_TOTAL_CHANGED');
  }
}

/**
 * 400 FEE_WAIVER_CONFIRM_REQUIRED with the live estimate of a kind-wide waiver's monthly cost, so the
 * screen shows the figure and asks once more. `reason` is `confirm_cost` (none confirmed) or
 * `estimate_moved` (the figure sent is no longer the live one).
 */
export class FeeWaiverConfirmException extends CodedHttpException {
  constructor(
    reason: 'confirm_cost' | 'estimate_moved',
    readonly costEstimateMinor: string,
  ) {
    super(400, 'FEE_WAIVER_CONFIRM_REQUIRED', reason);
  }
}

/**
 * 409 LIVE_KEY_HELD (public API step 6a): no live key is made or rolled for 72 hours after the sign-in
 * email changed; `availableFrom` (ISO 8601) is when it can be again.
 */
export class LiveKeyHeldException extends CodedHttpException {
  constructor(readonly availableFrom: string) {
    super(409, 'LIVE_KEY_HELD');
  }
}
