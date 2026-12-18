import {
  apiKeyCreateSchema,
  PUBLIC_API_SCOPES,
  PUBLISHABLE_SCOPES,
  type ApiKeyCreateRequest,
  type ApiKeyKind,
  type ApiKeyMode,
  type ApiKeyView,
  type DeveloperUsage,
} from '@tipme/contracts';
import { lines } from './developer-words.ts';

// Board D2's Make a key form (D2.4–D2.6) and the counts its stamps and limit slip show. Step 6a: a
// key in its last 24 hours after a roll (expiring) and revoked keys don't count towards the plan.
// Relative imports only: node --test reads this file.

export type KeyForm = {
  name: string;
  mode: ApiKeyMode;
  kind: ApiKeyKind;
  scopes: string[];
  /** Allowed websites, one per line (publishable keys only). */
  origins: string;
  /** Return URLs, one per line. */
  returnUrls: string;
};

const SECRET_DEFAULT = PUBLIC_API_SCOPES.filter(
  (s) => s !== 'tips.messages:read',
);

/** The board's defaults: a secret key with every scope but supporters' messages. */
export const defaultKeyForm = (mode: ApiKeyMode): KeyForm => ({
  name: '',
  mode,
  kind: 'secret',
  scopes: [...SECRET_DEFAULT],
  origins: '',
  returnUrls: '',
});

/** Kind changed: publishable keys may only have their two scopes; back to secret, the defaults. */
export const withKind = (form: KeyForm, kind: ApiKeyKind): KeyForm => ({
  ...form,
  kind,
  scopes:
    kind === 'publishable' ? [...PUBLISHABLE_SCOPES] : [...SECRET_DEFAULT],
});

/** What `POST /v1/me/developer/keys` gets. */
export function keyBody(
  form: KeyForm,
  emailCode?: string,
): ApiKeyCreateRequest {
  const returnUrls = lines(form.returnUrls);
  return {
    name: form.name.trim(),
    mode: form.mode,
    kind: form.kind,
    scopes: form.scopes as ApiKeyCreateRequest['scopes'],
    ...(form.kind === 'publishable'
      ? { allowedOrigins: lines(form.origins) }
      : {}),
    returnUrls,
    ...(form.mode === 'live' && emailCode !== undefined ? { emailCode } : {}),
  };
}

/**
 * The fields the contract refuses, checked here before a live key's code is sent (so nobody types a
 * code for a form the server will refuse). The server's own checks (addresses) still answer later.
 */
export function checkKeyForm(form: KeyForm): string[] {
  const parsed = apiKeyCreateSchema.safeParse(
    keyBody(form, form.mode === 'live' ? '000000' : undefined),
  );
  if (parsed.success) return [];
  const fields = new Set<string>();
  for (const issue of parsed.error.issues) {
    const top = issue.path[0];
    if (typeof top === 'string' && top !== 'emailCode') fields.add(top);
  }
  return [...fields];
}

/** Working keys (active, or expiring after a roll), and ended ones for the "Revoked" card. */
export function splitKeys(keys: readonly ApiKeyView[]) {
  return {
    working: keys.filter((k) => k.status !== 'revoked'),
    ended: keys.filter((k) => k.status === 'revoked'),
  };
}

/** Keys counted against the plan: active ones only. */
export function keyCounts(
  keys: readonly ApiKeyView[],
): Record<ApiKeyKind, number> {
  const active = keys.filter((k) => k.status === 'active');
  return {
    secret: active.filter((k) => k.kind === 'secret').length,
    publishable: active.filter((k) => k.kind === 'publishable').length,
  };
}

/** The plan's live key limit for a kind (board D2.12); null until the plan is known. */
export function keyLimit(
  liveKeys: readonly ApiKeyView[],
  usage: Pick<DeveloperUsage, 'plan' | 'plans'> | null,
  kind: ApiKeyKind,
) {
  if (!usage) return null;
  const name = kind === 'secret' ? 'live_secret_keys' : 'live_publishable_keys';
  const held = keyCounts(liveKeys)[kind];
  const cap = usage.plans[usage.plan][name];
  return {
    held,
    cap,
    full: held >= cap,
    plan: usage.plan,
    proCap: usage.plans.pro[name],
  };
}

/**
 * A 24-hour roll is refused while another key of the same mode and kind is in its 24 hours
 * (API_KEY_ROLL_RUNNING): when that one stops, for the refusal's "It ends {time}."
 */
export function rollEndsAt(
  keys: readonly ApiKeyView[],
  rolling: ApiKeyView,
): string | null {
  const other = keys.find(
    (k) =>
      k.id !== rolling.id &&
      k.status === 'expiring' &&
      k.mode === rolling.mode &&
      k.kind === rolling.kind &&
      k.expiresAt,
  );
  return other?.expiresAt ?? null;
}

/**
 * When a failed-payment pause ends: it holds every live key of the account at once (step 6a, m1),
 * so D2 says it once (fix round 1, I1). The latest end among working live keys, or null.
 */
export function livePause(keys: readonly ApiKeyView[]): string | null {
  let end: string | null = null;
  for (const k of keys) {
    if (k.mode !== 'live' || k.status === 'revoked' || !k.pausedUntil) continue;
    if (!end || Date.parse(k.pausedUntil) > Date.parse(end))
      end = k.pausedUntil;
  }
  return end;
}
