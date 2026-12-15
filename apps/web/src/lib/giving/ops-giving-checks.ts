import { percentToBps } from '../fee-percent.ts';
import { bpsAsPercent } from './settlement-ops.ts';

// The staff Giving screens' checks (Task 16, slice 3a, P2-2), lifted unchanged out of today's
// pages so the poster versions (plan 2026-12-14-ops-poster-giving) run exactly the same ones, in
// the same order, with the same words and the same request bodies. The server checks again.
// Relative imports only: node --test reads this file.

export type Checked<T> = { error: string } | { body: T };

const REASON_WORDS = 'Please write a reason of at least 10 characters.';

/** TipMe's fee on new gifts, Free and Pro (`/v1/ops/giving/fees`). */
export function givingFeesCheck(
  values: { free: string; pro: string; reason: string },
  state: {
    current: { freeBps: number; proBps: number };
    limits: { minBps: number; maxBps: number };
  },
): Checked<{ freeBps: string; proBps: string; reason: string }> {
  const { current, limits } = state;
  const range = `${bpsAsPercent(limits.minBps)} to ${bpsAsPercent(limits.maxBps)}`;
  const freeBps = percentToBps(values.free);
  const proBps = percentToBps(values.pro);
  const reason = values.reason.trim();
  if (freeBps === null || proBps === null)
    return {
      error: `Write each fee as a percentage from ${range}, for example 5 or 4.5.`,
    };
  if (
    [freeBps, proBps].some((bps) => bps < limits.minBps || bps > limits.maxBps)
  )
    return { error: `Each fee must be from ${range}.` };
  if (proBps > freeBps)
    return { error: 'Pro’s fee can’t be higher than Free’s.' };
  if (freeBps === current.freeBps && proBps === current.proBps)
    return { error: 'Choose fees different from the ones in use now.' };
  if (reason.length < 10) return { error: REASON_WORDS };
  return { body: { freeBps: String(freeBps), proBps: String(proBps), reason } };
}

/** The four limits, in screen order; the bounds are the server's, said in each hint. */
export const GIVING_LIMIT_FIELDS = [
  {
    name: 'dailyLimitMinor',
    label: 'Daily withdrawal limit (₦)',
    hint: '₦10,000 to ₦50,000,000 a day, per organisation.',
    money: true,
  },
  {
    name: 'firstWithdrawalCapMinor',
    label: 'First withdrawal limit (₦)',
    hint: 'From the minimum withdrawal up to the daily limit.',
    money: true,
  },
  {
    name: 'allowanceMinor',
    label: 'Allowance with no wait (₦)',
    hint: 'The first gifts an organisation gets arrive with no wait. 0 turns it off.',
    money: true,
  },
  {
    name: 'delayHours',
    label: 'Release wait (hours)',
    hint: '0 to 168. It halves for each clean day an organisation has.',
  },
] as const;

export type GivingLimitName = (typeof GIVING_LIMIT_FIELDS)[number]['name'];

/** Whole naira typed by staff, as minor units; null when it isn't a whole amount. */
export const nairaToMinor = (text: string): string | null => {
  const clean = text.replace(/[₦,\s]/g, '');
  return /^(0|[1-9][0-9]{0,9})$/.test(clean) ? `${clean}00` : null;
};
export const minorToNaira = (minor: string) =>
  String(BigInt(minor) / BigInt(100));

/** What each limit's box starts with: the limit in force, in whole naira (hours as they are). */
export function limitDefaults(
  current: Record<GivingLimitName, string | number>,
): Record<GivingLimitName, string> {
  const out = {} as Record<GivingLimitName, string>;
  for (const field of GIVING_LIMIT_FIELDS)
    out[field.name] =
      'money' in field
        ? minorToNaira(String(current[field.name]))
        : String(current[field.name]);
  return out;
}

/** The whole set of limits, with a reason (`/v1/ops/giving/limits`). */
export function givingLimitsCheck(
  values: Record<GivingLimitName | 'reason', string>,
): Checked<Record<string, unknown>> {
  const body: Record<string, unknown> = {};
  for (const field of GIVING_LIMIT_FIELDS) {
    const text = (values[field.name] ?? '').trim();
    if ('money' in field) {
      const minor = nairaToMinor(text);
      if (minor === null)
        return { error: `${field.label}: write a whole amount in naira.` };
      body[field.name] = minor;
    } else {
      if (!/^[0-9]{1,3}$/.test(text))
        return { error: `${field.label}: write a whole number.` };
      body[field.name] = Number(text);
    }
  }
  const reason = (values.reason ?? '').trim();
  if (reason.length < 10) return { error: REASON_WORDS };
  body['reason'] = reason;
  return { body };
}

/** Giving Pro's grace and the largest gift (`/v1/ops/giving/settings`). */
export function givingSettingsCheck(
  values: { graceDays: string; maxGift: string; reason: string },
  state: {
    current: { graceDays: number; maxGiftMinor: string | null };
    minGiftMinor: string;
    graceDaysMin: number;
    graceDaysMax: number;
  },
): Checked<{ graceDays: number; maxGiftMinor: string | null; reason: string }> {
  const grace = values.graceDays.trim();
  if (
    !/^[0-9]{1,2}$/.test(grace) ||
    Number(grace) < state.graceDaysMin ||
    Number(grace) > state.graceDaysMax
  )
    return {
      error: `Grace: write a whole number of days from ${state.graceDaysMin} to ${state.graceDaysMax}.`,
    };
  const max = values.maxGift.trim().replace(/[₦,\s]/g, '');
  let maxGiftMinor: string | null = null;
  if (max) {
    if (!/^[1-9][0-9]{0,9}$/.test(max))
      return {
        error:
          'Largest gift: write a whole amount in naira, or leave it empty for none.',
      };
    maxGiftMinor = `${max}00`;
    if (BigInt(maxGiftMinor) < BigInt(state.minGiftMinor))
      return {
        error:
          'Largest gift: it can’t be below the smallest gift anyone can give.',
      };
  }
  // Saving the values in force would only add a duplicate row to the history.
  if (
    Number(grace) === state.current.graceDays &&
    maxGiftMinor === state.current.maxGiftMinor
  )
    return { error: 'Nothing to save: these are the settings in force.' };
  const reason = values.reason.trim();
  if (reason.length < 10) return { error: REASON_WORDS };
  return { body: { graceDays: Number(grace), maxGiftMinor, reason } };
}

/** The route a new organisation starts on (`/v1/ops/giving/default-route`). */
export function defaultRouteCheck(
  selected: 'direct' | 'collect',
  inForce: 'direct' | 'collect',
  reasonText: string,
): Checked<{ route: 'direct' | 'collect'; reason: string }> {
  if (selected === inForce)
    return { error: 'Nothing to save: this is the default in force.' };
  const reason = reasonText.trim();
  if (reason.length < 1) return { error: 'Please write a reason.' };
  return { body: { route: selected, reason } };
}
