import {
  normaliseReferralCode,
  safeNextPath,
  type DeviceSignals,
  type ReferralConfig,
} from '@tipme/contracts';

/**
 * The calls behind the /r page, the sign-up field and the sign-in body (spec
 * 2026-12-08-referral-links-design §5). Written against a small `Api` so tests drive them without a
 * browser. Signals go in request bodies only, never an address, and nothing here logs a code or a
 * signal.
 */

/** What these calls need of `apiFetch`: the POSTs carry the CSRF header and the cookie there. */
export type ReferralApi = (
  path: string,
  init?: { method?: string; body?: unknown },
) => Promise<{ ok: true; data: unknown } | { ok: false }>;

export type CollectSignals = () => Promise<DeviceSignals>;

const CONFIG = '/v1/referrals/config';
const VISIT = '/v1/referrals/visit';
const PENDING = '/v1/referrals/pending';
const CHECK = '/v1/referrals/check';

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null;

/** Whether referrals are on (and device matching); null when they are off, or the answer is unclear. */
export async function loadReferralConfig(
  api: ReferralApi,
): Promise<ReferralConfig | null> {
  try {
    const answer = await api(CONFIG);
    if (!answer.ok) return null;
    const data = record(answer.data);
    return data ? { deviceMatch: data['deviceMatch'] === true } : null;
  } catch {
    return null;
  }
}

/** The code waiting for this visitor (cookie, else device mark); null when none, or on any error. */
export async function loadPendingCode({
  api,
  config,
  collect,
}: {
  api: ReferralApi;
  config: ReferralConfig;
  collect: CollectSignals;
}): Promise<string | null> {
  try {
    const body = config.deviceMatch ? { signals: await collect() } : {};
    const answer = await api(PENDING, { method: 'POST', body });
    if (!answer.ok) return null;
    const code = record(answer.data)?.['code'];
    return typeof code === 'string' && code !== '' ? code : null;
  } catch {
    return null;
  }
}

export type CodeCheck = 'empty' | 'valid' | 'invalid' | 'unknown';

/** Asks whether a typed code is a live one. An error is `unknown`, which never blocks or warns. */
export async function checkReferralCode(
  api: ReferralApi,
  typed: string,
): Promise<CodeCheck> {
  if (typed.trim() === '') return 'empty';
  const code = normaliseReferralCode(typed);
  if (!code) return 'invalid';
  try {
    const answer = await api(CHECK, { method: 'POST', body: { code } });
    if (!answer.ok) return 'unknown';
    const valid = record(answer.data)?.['valid'];
    return valid === true ? 'valid' : valid === false ? 'invalid' : 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * What the sign-in check (`/v1/auth/verify`) adds. `field` is the sign-up form's referral field,
 * or null where there is none (sign-in). A code that came from a link is never sent back as
 * typed: the server uses its own cookie or mark. Config null: no field, no signals.
 */
export async function referralVerifyFields({
  config,
  field,
  collect,
}: {
  config: ReferralConfig | null;
  field: { code: string; locked: boolean } | null;
  collect: CollectSignals;
}): Promise<{ referralCode?: string; deviceSignals?: DeviceSignals }> {
  if (!config) return {};
  const fields: { referralCode?: string; deviceSignals?: DeviceSignals } = {};
  const typed = field && !field.locked ? field.code.trim() : '';
  if (typed !== '') fields.referralCode = typed;
  if (config.deviceMatch) {
    try {
      fields.deviceSignals = await collect();
    } catch {
      // Signals are optional: sign-in goes on without them.
    }
  }
  return fields;
}

/**
 * The /r/<code> page's work: read the switches; with referrals off just go on; otherwise tell the
 * server about the visit (signals only with device matching on), then go on. It always goes on,
 * whatever the answers, and every code gets the same treatment, so the page cannot be used to find
 * which codes exist. `next` is cleaned by the one shared function.
 */
export async function runReferralVisit({
  code,
  next,
  api,
  collect,
  replace,
}: {
  code: string;
  next: string | null | undefined;
  api: ReferralApi;
  collect: CollectSignals;
  replace: (to: string) => void;
}): Promise<void> {
  try {
    const config = await loadReferralConfig(api);
    if (config) {
      const signals = config.deviceMatch ? await collect() : undefined;
      await api(VISIT, {
        method: 'POST',
        body: signals ? { code, signals } : { code },
      });
    }
  } catch {
    // A visit that fails still lands on the page it was for.
  }
  replace(safeNextPath(next));
}
