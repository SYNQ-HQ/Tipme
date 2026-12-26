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

/**
 * 409 WITHDRAWAL_PIN_HELD (ADR-0017): a set withdrawal PIN isn't replaced for 72 hours after the sign-in
 * email changed; `availableFrom` (ISO 8601) is when it can be again.
 */
export class WithdrawalPinHeldException extends CodedHttpException {
  constructor(readonly availableFrom: string) {
    super(409, 'WITHDRAWAL_PIN_HELD');
  }
}

/**
 * 429 SIGN_IN_LOCKED or TOO_MANY_CODES from a route that sends an email code: no code was sent, and
 * `retryAfterSeconds` (in the body and as Retry-After) says when one can be asked for. Both limits
 * are per address, never per account, so the wait reveals nothing about who has one.
 */
export class CodeWaitException extends CodedHttpException {
  declare readonly retryAfterSeconds: number;
  constructor(
    code: 'SIGN_IN_LOCKED' | 'TOO_MANY_CODES',
    retryAt: Date,
    now = new Date(),
  ) {
    super(
      429,
      code,
      undefined,
      Math.max(1, Math.ceil((retryAt.getTime() - now.getTime()) / 1000)),
    );
  }
}

/**
 * The 429 for a code request that sent nothing (`locked` or `rate_limited`, with when to ask again),
 * or for a code check that met a lock (with when it ends); null for any other answer, including a
 * bare string, which the caller handles itself.
 */
export function codeRefused(
  answer: string | { status: string; retryAt?: Date },
): CodeWaitException | null {
  if (typeof answer === 'string' || !answer.retryAt) return null;
  if (answer.status === 'locked')
    return new CodeWaitException('SIGN_IN_LOCKED', answer.retryAt);
  if (answer.status === 'rate_limited')
    return new CodeWaitException('TOO_MANY_CODES', answer.retryAt);
  return null;
}
