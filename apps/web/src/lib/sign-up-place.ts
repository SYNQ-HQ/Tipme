// Where someone is in sign-up, kept in this tab only (28 Dec 2026). A phone may reload the page while
// they read the code in their email app; without this they started again and asked for a new code.
// The code itself is never kept. Pure but for the storage it is handed: unit tests load it.

export interface SignUpPlace {
  /** "Get tipped" or "For businesses"; null until one is chosen. */
  path: 'tipped' | 'business' | null;
  /** Where the code went; empty before one is sent and once it has been used. */
  email: string;
  /** A code was sent there and can still be used. */
  codeSent: boolean;
  /** The referral code they typed on the email step, which the code step sends. */
  referral: string;
}

interface Kept {
  path?: 'tipped' | 'business' | null;
  email?: string;
  sentAt?: number | null;
  referral?: string;
}

const KEY = 'tipme.sign-up';
/** The code's own life, as the email says. */
const CODE_LASTS_MS = 10 * 60_000;
/** After this long the tab is a new visit. */
const PLACE_LASTS_MS = 60 * 60_000;

type Tab = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** Read inside each try: a browser that blocks storage throws on the name itself. */
const tab = (given?: Tab) => given ?? sessionStorage;

function read(now: number, store?: Tab): Kept | null {
  try {
    const found: unknown = JSON.parse(tab(store).getItem(KEY) ?? 'null');
    if (typeof found !== 'object' || found === null) return null;
    const { at, path, email, sentAt, referral } = found as Record<
      string,
      unknown
    >;
    if (typeof at !== 'number' || now - at >= PLACE_LASTS_MS) return null;
    return {
      path: path === 'tipped' || path === 'business' ? path : null,
      email: typeof email === 'string' ? email : '',
      sentAt: typeof sentAt === 'number' ? sentAt : null,
      referral: typeof referral === 'string' ? referral : '',
    };
  } catch {
    return null;
  }
}

export function signUpPlace(now = Date.now(), store?: Tab): SignUpPlace | null {
  const kept = read(now, store);
  if (!kept) return null;
  const { path = null, email = '', sentAt = null, referral = '' } = kept;
  return {
    path,
    email,
    codeSent: email !== '' && sentAt !== null && now - sentAt < CODE_LASTS_MS,
    referral,
  };
}

/** Adds to what is kept; what isn't named stays as it was. */
export function keepSignUpPlace(
  change: Kept,
  now = Date.now(),
  store?: Tab,
): void {
  try {
    tab(store).setItem(
      KEY,
      JSON.stringify({ ...read(now, store), ...change, at: now }),
    );
  } catch {
    // Storage blocked: a reload starts again, as before.
  }
}

/** Sign-up is over. */
export function forgetSignUpPlace(store?: Tab): void {
  try {
    tab(store).removeItem(KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
}
