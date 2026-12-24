import { z } from 'zod';

/*
 * The withdrawal PIN (owner, 24 Dec 2026; ADR-0017): 4 digits a person enters each time they withdraw
 * their own balance, a business's they own, or their app's earnings, behind the `withdrawal_pin`
 * switch. An organisation's withdrawals never ask for it.
 */

/** Wrong tries in a row before withdrawals lock, until a new PIN is set with an emailed code. */
export const WITHDRAWAL_PIN_TRIES = 5;

/** How long withdrawals wait after a PIN is replaced (never after the first one is set). */
export const WITHDRAWAL_PIN_RESET_WAIT_MS = 24 * 60 * 60_000;

export const withdrawalPinSchema = z.string().regex(/^\d{4}$/);

// 7890 and 0987 are runs on a phone's keys, so 0 follows 9 as well as starting before 1.
const RUNS = ['01234567890', '09876543210'] as const;

/** Too easy to guess, so refused: one digit four times, or a run up or down. */
export const isEasyWithdrawalPin = (pin: string): boolean =>
  /^(\d)\1{3}$/.test(pin) || RUNS.some((run) => run.includes(pin));

/** `PUT /v1/me/withdrawal-pin`: the code sent by `POST /v1/me/withdrawal-pin/code`, and the new PIN. */
export const withdrawalPinSetSchema = z
  .object({
    emailCode: z.string().regex(/^\d{6}$/),
    pin: withdrawalPinSchema,
  })
  .strict();
export type WithdrawalPinSetRequest = z.infer<typeof withdrawalPinSetSchema>;

/**
 * `GET /v1/me/withdrawal-pin`, and what a successful `PUT` answers. While `required` is false (the
 * switch is off) a withdrawal takes no PIN and the other fields change nothing. Times are ISO 8601.
 */
export interface WithdrawalPinState {
  /** A withdrawal needs the PIN now. */
  required: boolean;
  /** The person has set one. Not set, they set it before their first withdrawal. */
  set: boolean;
  /** Five wrong tries: only a new PIN opens withdrawals again. */
  locked: boolean;
  /** Tries left before it locks: 5 with none wrong, 0 when locked. */
  triesLeft: number;
  /** After a new PIN: when withdrawals open. Null when they are not waiting. */
  withdrawalsFrom: string | null;
  /**
   * The sign-in email changed in the last 72 hours: from when a set PIN can be replaced. Null when it
   * can be now. A first PIN can always be set.
   */
  resetFrom: string | null;
}
