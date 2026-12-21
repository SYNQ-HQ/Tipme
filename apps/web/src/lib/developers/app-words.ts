import type {
  AppReviewState,
  OAuthAppInput,
  OAuthAppView,
  PublicApiScope,
} from '@tipme/contracts';
import { feeFormOf, feeSettingOfForm, type FeeForm } from './app-fee-words.ts';

// Developers → Apps (public API step 8, boards A1–A4, artifact WuaZC9HXBo6ezBisVDKGG3 #/apps,
// approved 20 Dec 2026): the words and the form's conversions, pure so node --test can run them.
// Relative imports only.

export type StateTone = '' | 'ok' | 'warn' | 'bad';

/** A review state's tag (board STW). */
export function reviewTag(
  state: AppReviewState,
  changes = false,
): { tone: StateTone; label: string; dot: boolean } {
  if (state === 'reviewed' && changes)
    return { tone: 'warn', label: 'Changes waiting for review', dot: true };
  switch (state) {
    case 'under':
      return { tone: 'warn', label: 'Under review', dot: true };
    case 'reviewed':
      return { tone: 'ok', label: 'Reviewed', dot: false };
    case 'rejected':
      return { tone: 'bad', label: 'Rejected', dot: false };
    case 'suspended':
      return { tone: 'bad', label: 'Suspended by TipMe', dot: false };
    default:
      return { tone: '', label: 'Not reviewed', dot: false };
  }
}

/** A4's giant word and sentence for each state (board a4 M). */
export function reviewWords(
  app: Pick<OAuthAppView, 'reviewState' | 'pendingRevision'>,
): {
  word: string | null;
  title: string;
  before: string;
  em: string;
  after: string;
} {
  if (app.reviewState === 'reviewed' && app.pendingRevision)
    return {
      word: 'Reviewed.',
      title: 'Reviewed',
      before: 'Your new changes are ',
      em: 'waiting for review',
      after: '. Until then, people see the reviewed version.',
    };
  switch (app.reviewState) {
    case 'under':
      return {
        word: 'Waiting.',
        title: 'Waiting',
        before: 'TipMe staff are checking it. We’ll email you ',
        em: 'when it’s decided',
        after: '.',
      };
    case 'rejected':
      return {
        word: 'Not yet.',
        title: 'Not yet',
        before: 'TipMe ',
        em: 'couldn’t approve it',
        after: ' yet. Fix what’s below and send it again.',
      };
    case 'reviewed':
      return {
        word: 'Reviewed.',
        title: 'Reviewed',
        before: 'Anyone with a TipMe account ',
        em: 'can connect it',
        after: ' now.',
      };
    case 'suspended':
      return {
        word: 'Stopped.',
        title: 'Stopped',
        before: 'TipMe ',
        em: 'suspended this app',
        after: '. It can’t reach any account.',
      };
    default:
      return {
        word: null,
        title: 'Not reviewed',
        before: 'Works in test mode, and live ',
        em: 'on your own account only',
        after: '. Send it for review before anyone else connects it live.',
      };
  }
}

/** The app form as typed (board A2): text areas hold one address per line. */
export interface AppForm {
  name: string;
  kind: 'server' | 'public';
  website: string;
  privacyUrl: string;
  redirectUris: string;
  returnUrls: string;
  scopes: PublicApiScope[];
  webhookUrlTest: string;
  webhookUrlLive: string;
  /** An uploaded logo's id (fix round 1), or null: the tile shows the first letter. */
  logoUploadId: string | null;
  /**
   * A picked logo not uploaded yet (fix round 2, N-1 ruling): it goes up right before the app is saved,
   * never on pick, so an abandoned form leaves nothing on the server.
   */
  logoFile?: File | null;
  /** Public API step 9 (F1): the app's fee as typed. */
  fee: FeeForm;
  /** Whether app fees are open (switch on and TipMe's cap set): closed, the fee can't be set. */
  feesOpen: boolean;
  /**
   * I-3 (owner, 21 Dec 2026, option 1): whether the owner is on You collect. Not, the fee field is
   * off ("Move to You collect to add a fee.") and Save sends no fee.
   */
  ownerOnCollect: boolean;
}

export const blankAppForm = (): AppForm => ({
  name: '',
  kind: 'server',
  website: '',
  privacyUrl: '',
  redirectUris: '',
  returnUrls: '',
  scopes: ['pages:read'],
  webhookUrlTest: '',
  webhookUrlLive: '',
  logoUploadId: null,
  fee: { kind: 'none', percent: '', naira: '' },
  feesOpen: false,
  ownerOnCollect: true,
});

export function formOf(app: OAuthAppView): AppForm {
  return {
    name: app.name,
    kind: app.kind,
    website: app.website,
    privacyUrl: app.privacyUrl,
    redirectUris: app.redirectUris.join('\n'),
    returnUrls: app.returnUrls.join('\n'),
    scopes: [...app.scopes],
    webhookUrlTest: app.webhooks.test?.url ?? '',
    webhookUrlLive: app.webhooks.live?.url ?? '',
    logoUploadId: app.logoUploadId,
    fee: feeFormOf(app.fee),
    feesOpen: app.feesOpen ?? false,
    // An older API sends no flag: the fee field works as before, and the API still refuses.
    ownerOnCollect: app.ownerOnCollect ?? true,
  };
}

const linesOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const orNull = (text: string) => (text.trim() ? text.trim() : null);

/** The body the API takes (oauthAppInputSchema); the description is the review note's, kept apart. */
export function bodyOf(form: AppForm, description = ''): OAuthAppInput {
  return {
    name: form.name.trim(),
    logoUploadId: form.logoUploadId,
    kind: form.kind,
    website: form.website.trim(),
    privacyUrl: form.privacyUrl.trim(),
    redirectUris: linesOf(form.redirectUris),
    returnUrls: linesOf(form.returnUrls),
    scopes: form.scopes,
    webhookUrlTest: orNull(form.webhookUrlTest),
    webhookUrlLive: orNull(form.webhookUrlLive),
    description,
    // Step 9 (F1): sent only while fees are open. A fee that isn't one goes as 0 bps, which the API
    // refuses on the fee field, so the form marks it with the board's words.
    // I-3: nor while the owner isn't on You collect (the field is off; a fee saved before stays).
    ...(form.feesOpen && form.ownerOnCollect !== false
      ? { fee: feeSettingOfForm(form.fee) ?? { kind: 'percent', bps: 0 } }
      : {}),
  };
}

export type AppFormField =
  | 'name'
  | 'logoUploadId'
  | 'website'
  | 'privacyUrl'
  | 'redirectUris'
  | 'returnUrls'
  | 'scopes'
  | 'webhookUrlTest'
  | 'webhookUrlLive'
  | 'fee';

/** The board's words under each field the API refused (A2.3). */
export const FIELD_WORDS: Record<AppFormField, string> = {
  name: 'Give it a name of up to 40 characters that isn’t TipMe or another brand.',
  logoUploadId: 'That logo didn’t save. Upload it again.',
  website: 'Use an address that starts with https://.',
  privacyUrl:
    'Add your privacy policy’s address. People see it before they connect.',
  redirectUris:
    'Use https, one per line, up to 10, with no # part. http works only for http://localhost, on test connections.',
  returnUrls:
    'Use https, one per line, up to 10, with no # part. http works only for http://localhost, on test connections.',
  scopes: 'Pick at least one.',
  webhookUrlTest: 'Use an address that starts with https://.',
  webhookUrlLive: 'Live webhooks need https and a public address.',
  fee: 'Use a percent above 0 with up to two decimals, like 2.5, or whole naira.',
};

const FIELDS = new Set<string>(Object.keys(FIELD_WORDS));

/** The refused fields the form can mark, in the form's order. */
export function fieldErrors(
  fields: readonly string[] | undefined,
): Partial<Record<AppFormField, string>> {
  const out: Partial<Record<AppFormField, string>> = {};
  for (const raw of fields ?? []) {
    const field = raw.split('.')[0] ?? raw;
    if (FIELDS.has(field))
      out[field as AppFormField] = FIELD_WORDS[field as AppFormField];
  }
  return out;
}

/** Board F1: a percent fee above the cap TipMe sets (the cap's number is never shown). */
export const ABOVE_CAP_WORDS =
  'That’s above the cap TipMe sets. Lower it to the cap or under.';

/** I-3 (owner, 21 Dec 2026, option 1): only an owner on You collect can charge an app fee. */
export const MOVE_TO_COLLECT_WORDS =
  'Move to You collect to add a fee. Ask us from Get help and we’ll move your account.';

/** The fields a refused save marks: VALIDATION_FAILED's fields, or the fee above the cap (F1). */
export function formErrorsOf(r: {
  code?: string;
  fields?: readonly string[];
}): Partial<Record<AppFormField, string>> {
  if (r.code === 'APP_FEE_TOO_HIGH') return { fee: ABOVE_CAP_WORDS };
  if (r.code === 'APP_FEE_OWNER_NOT_COLLECT')
    return { fee: MOVE_TO_COLLECT_WORDS };
  return r.code === 'VALIDATION_FAILED' ? fieldErrors(r.fields) : {};
}

/** "Check the 4 fields marked below." */
export const markedLine = (count: number) =>
  count === 1
    ? 'Check the field marked below.'
    : `Check the ${count} fields marked below.`;

export const PLAN_LABEL: Record<'free' | 'pro' | 'business_pro', string> = {
  free: 'Free',
  pro: 'Pro',
  business_pro: 'Business Pro',
};

/** The limit slip's last line (board a1 LIMS) and the plan it points to, if any. */
export function limitWords(plan: 'free' | 'pro' | 'business_pro'): {
  more: string;
  upgrade: 'Pro' | 'Business Pro' | null;
} {
  if (plan === 'free')
    return {
      more: 'Pro has up to 5 apps, Business Pro up to 10.',
      upgrade: 'Pro',
    };
  if (plan === 'pro')
    return { more: 'Business Pro has up to 10.', upgrade: 'Business Pro' };
  return { more: 'Need more? Ask us about a custom agreement.', upgrade: null };
}

/** "128 live connections · 3 test" (board appRow). */
export function connectionsLine(c: { live: number; test: number }): string {
  const live = c.live
    ? `${c.live} live connection${c.live === 1 ? '' : 's'}`
    : 'No live connections';
  return `${live} · ${c.test ? `${c.test} test` : 'no test'}`;
}
