import type {
  AccountResetConfirmResult,
  AccountResetDeclineResult,
  AccountResetPreview,
  AccountResetRefusal,
} from '@tipme/contracts';
import { PERSON_RESET_REFUSAL_WORDS } from './account-reset-words.ts';

/*
 * The person's reset link (spec 2026-11-27 §5.4, §7.2): `/account/reset#r=<token>`. The token is a
 * bearer secret. It lives in the fragment, so it never reaches a server log; the page takes it out
 * of the address bar at once and keeps it in this tab only, so a reload or signing in keeps it. It
 * never goes into a URL, a `next` link, analytics or an error report: it travels to the API only in
 * a POST body.
 */

/** Where the link opens, and where signing in comes back to. Never carries the token. */
export const RESET_RETURN_PATH = '/account/reset';
export const RESET_LINK_KEY = 'tipme.reset-link';
const RESET_LINK_PREFIX = '#r=';
// 32 random bytes in base64url (contracts `accountResetTokenSchema`).
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The token in a fragment, or null unless it is exactly `#r=` and 43 base64url characters. */
export function tokenFromHash(hash: string): string | null {
  if (!hash.startsWith(RESET_LINK_PREFIX)) return null;
  const token = hash.slice(RESET_LINK_PREFIX.length);
  return TOKEN.test(token) ? token : null;
}

function stored(): string | null {
  try {
    return tokenFromHash(
      `${RESET_LINK_PREFIX}${sessionStorage.getItem(RESET_LINK_KEY) ?? ''}`,
    );
  } catch {
    return null;
  }
}

/** The token from the address bar (moved into this tab's storage and out of the bar), or the kept one. */
export function takeResetToken(): string | null {
  // A link in the address bar wins over one kept earlier, even a broken one.
  if (!location.hash.startsWith(RESET_LINK_PREFIX)) return stored();
  const here = tokenFromHash(location.hash);
  history.replaceState(null, '', location.pathname + location.search);
  if (!here) {
    clearResetToken();
    return null;
  }
  try {
    sessionStorage.setItem(RESET_LINK_KEY, here);
  } catch {
    // Storage blocked: the link works now; opening it again works later.
  }
  return here;
}

/** Forgets the token once the link can't be used again (done, declined, expired, cancelled, invalid). */
export function clearResetToken(): void {
  try {
    sessionStorage.removeItem(RESET_LINK_KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
}

export type ResetView =
  | { kind: 'sign_in'; heading: string; lede: string; returnTo: string }
  | {
      kind: 'open';
      heading: string;
      lede: string;
      clearsHeading: string;
      clears: string[];
      keepsHeading: string;
      keeps: string[];
      alarm: { title: string; text: string };
      confirm: string;
      decline: string;
    }
  | { kind: 'refused'; heading: string; text: string }
  | {
      kind: 'done';
      heading: string;
      action: { label: string; href: string };
    }
  | {
      kind: 'expired' | 'cancelled' | 'declined' | 'invalid';
      heading: string;
      text?: string;
    };

/** Spec §8.1, word for word, as the confirm email lists them. */
const CLEARS = [
  'your name, bio, photo and cover',
  'your links',
  'your page style and designs',
  'your tip amounts and thank-you message',
  'your campaigns, monthly recaps and the supporters who chose to be recognised',
];
const CLEARS_PAYMENT = 'your bank account and your link to our payment partner';
// Owner, 3 Dec 2026 (P-6): no Giving line here.
const keepsFor = (handle: string) => [
  'your sign-in',
  'your email',
  `your username @${handle} (you can change it once for free while you set up)`,
  'your Pro',
  'your business roles',
  'all your tips, withdrawals and statements',
];
const KEEPS_PAYMENT =
  'your bank account and payment setup, because money has already been paid through them. You can change your bank account as usual from your settings.';

const refusedView = (refusal: string | undefined): ResetView => ({
  kind: 'refused',
  heading: "We can't reset your page yet",
  // A code this screen doesn't know yet still reads as words: support helps.
  text:
    PERSON_RESET_REFUSAL_WORDS[refusal as AccountResetRefusal] ??
    PERSON_RESET_REFUSAL_WORDS.WITHDRAWAL_HOLD,
});

const INVALID: ResetView = {
  kind: 'invalid',
  heading: "This link doesn't work.",
  text: "Check that you're signed in to the account the email was sent to, or ask our support team for a new link.",
};

/**
 * What the page shows for an answer from the preview, confirm or decline route. Signed out there is
 * nothing to read yet: they sign in here and come back to the same path, the token kept in this tab.
 */
export function resetViewOf(
  answer:
    | AccountResetPreview
    | AccountResetConfirmResult
    | AccountResetDeclineResult
    | null,
  signedIn: boolean,
): ResetView {
  if (!signedIn)
    return {
      kind: 'sign_in',
      heading: 'Reset your page?',
      lede: 'Sign in to the account the email was sent to. Then you can see what a reset clears and keeps.',
      returnTo: RESET_RETURN_PATH,
    };
  if (!answer) return INVALID;
  switch (answer.state) {
    case 'open': {
      // A confirm would be refused now: say why before they choose.
      if ('refusal' in answer && answer.refusal)
        return refusedView(answer.refusal);
      const preview = answer as AccountResetPreview;
      // The API always names the page on an open link; an answer without it is not one to act on.
      if (!preview.handle) return INVALID;
      const handle = preview.handle;
      return {
        kind: 'open',
        heading: 'Reset your page?',
        lede: `Our support team started a reset of your page @${handle}, as you asked. Nothing changes until you confirm.`,
        clearsHeading: 'This will clear',
        clears:
          preview.paymentSetup === 'clear'
            ? [...CLEARS, CLEARS_PAYMENT]
            : [...CLEARS],
        keepsHeading: 'This keeps',
        keeps:
          preview.paymentSetup === 'keep'
            ? [...keepsFor(handle), KEEPS_PAYMENT]
            : keepsFor(handle),
        alarm: {
          title: "This can't be undone.",
          text: "Once you confirm, what's listed above is gone for good.",
        },
        confirm: 'Reset my page',
        decline: "Don't reset",
      };
    }
    case 'refused':
      return refusedView(answer.refusal);
    case 'done':
      return {
        kind: 'done',
        heading: 'Your page is ready to set up again',
        action: { label: 'Set up your page', href: '/dashboard' },
      };
    case 'expired':
      return {
        kind: 'expired',
        heading: 'This link has expired.',
        text: 'Ask our support team for a new one.',
      };
    case 'cancelled':
      return {
        kind: 'cancelled',
        heading: 'This reset was cancelled.',
        text: 'Nothing on your page changed.',
      };
    case 'declined':
      return { kind: 'declined', heading: 'Nothing on your page changed.' };
    default:
      return INVALID;
  }
}

/** What the page shows: checking, a view (with an error beside the choice), or a link it couldn't read. */
export type ResetScreen =
  | { step: 'checking' }
  | { step: 'view'; view: ResetView; error?: string }
  /** The preview couldn't be read: too many tries, or no answer. */
  | { step: 'unread'; limited: boolean }
  /** A confirm whose outcome is unknown, and the link no longer answers "open". */
  | { step: 'unknown' };

/** A preview read: its answer, or the status it failed with (0 for no answer). */
export type PreviewRead =
  { ok: true; preview: AccountResetPreview } | { ok: false; status: number };

export const RESET_TOO_MANY_TRIES =
  'Too many tries. Please wait a while and try again.';
export const RESET_COULD_NOT_RESET =
  'We couldn’t reset your page. Please try again.';
export const RESET_COULD_NOT_DECLINE = 'We couldn’t do that. Please try again.';

const view = (shown: ResetView, error?: string): ResetScreen =>
  error === undefined
    ? { step: 'view', view: shown }
    : { step: 'view', view: shown, error };
/** Signed out, or a browser the website's lock closed (423): signing in answers both. */
const signedOut = (status: number) => status === 401 || status === 423;
const SIGN_IN = () => view(resetViewOf(null, false));
const BAD_LINK = () => view(resetViewOf(null, true));

/** The link read on load, after sign-in or on "Try again". */
export function screenAfterPreview(read: PreviewRead): ResetScreen {
  if (read.ok) return view(resetViewOf(read.preview, true));
  if (signedOut(read.status)) return SIGN_IN();
  // The token's shape was refused: the same neutral answer as any link that doesn't work.
  if (read.status === 400) return BAD_LINK();
  return { step: 'unread', limited: read.status === 429 };
}

/**
 * A confirm that didn't answer with a state. Signed out and a bad link are known at once; anything
 * else needs the link read again (`'reread'`), and then claims nothing it can't prove: a link still
 * open means nothing changed, but a used link reads as invalid, so the reset may have gone through.
 */
export function screenAfterFailedConfirm(
  status: number,
  reread?: PreviewRead,
): ResetScreen | 'reread' {
  if (signedOut(status)) return SIGN_IN();
  if (status === 400) return BAD_LINK();
  if (!reread) return 'reread';
  if (!reread.ok) {
    if (signedOut(reread.status)) return SIGN_IN();
    if (reread.status === 400) return BAD_LINK();
    return { step: 'unknown' };
  }
  if (reread.preview.state === 'invalid') return { step: 'unknown' };
  const shown = resetViewOf(reread.preview, true);
  if (shown.kind !== 'open') return view(shown);
  return view(
    shown,
    status === 429 ? RESET_TOO_MANY_TRIES : RESET_COULD_NOT_RESET,
  );
}

/** A decline that didn't answer with a state: a new screen, or an error beside the choice. */
export function screenAfterFailedDecline(
  status: number,
): { screen: ResetScreen } | { error: string } {
  if (signedOut(status)) return { screen: SIGN_IN() };
  if (status === 400) return { screen: BAD_LINK() };
  return {
    error: status === 429 ? RESET_TOO_MANY_TRIES : RESET_COULD_NOT_DECLINE,
  };
}
