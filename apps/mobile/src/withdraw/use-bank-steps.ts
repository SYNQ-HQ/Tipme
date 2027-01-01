import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type Dispatch,
} from 'react';
import {
  COLLECT_MOVE_BLOCKS,
  collectLegalNameSchema,
  type CollectBankAddResponse,
  type CollectBankLookupResponse,
  type CollectBankState,
  type CollectBankView,
  type PayoutBankResolveResponse,
  type PayoutDestinationView,
} from '@tipme/contracts';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { bankFormMessage } from '@/lib/bank-form-words';
import { addFailureWords } from '@/lib/collect-bank-add-words';
import { NameChecks, nameCheckKey } from '@/lib/name-check';
import { COLLECT_BANK_CHANGED } from '@/lib/owner-attention';
import { apiFetch } from '@/lib/session-client';

// Adding a bank account, without its drawing: what is asked, in what order, and what each refusal says. Both
// phones draw the same steps (bank-form.tsx, bank-pages.tsx). The rules are the website's.

export const NEW_CODE = 'We’ve sent a new code.';
export const CODE_SHORT = 'Enter the 6-digit code from your email.';
export const NUMBER_SHORT = 'Enter your 10-digit account number.';
export const CHECKS_USED =
  'You’ve used today’s account checks. Try again tomorrow.';

// The next three are the website's, kept in files that draw its forms (get-paid-card.tsx and
// collect-bank-form.tsx), so they can't be shared.
/** Refusals of the code itself: nothing was spent, so the code step stays. */
const CODE_REFUSALS: ReadonlySet<string> = new Set([
  'CODE_INVALID',
  'CODE_EXPIRED',
  'SIGN_IN_LOCKED',
]);
/** A refusal whose words the server owns. */
const SERVER_WORDS: ReadonlySet<string> = new Set([
  'BANK_RECHECK_LATER',
  'NAME_LOCKED',
  'WITHDRAWALS_PAUSED',
]);
/** The partner's answer never came: the details may have been added, so nothing invites another try. */
export const STILL_WAITING =
  'We’re still waiting to hear back. Check again in a few minutes.';

export const digitsOf = (text: string) => text.replace(/\D/g, '');

/* ---------- a person TipMe collects for ---------- */

export type CollectStep =
  | { kind: 'details' }
  | { kind: 'looking' }
  | { kind: 'confirm'; bankName: string }
  /** `again`: another one, from the code's own page. */
  | { kind: 'sending'; bankName: string; again: boolean }
  | { kind: 'code'; bankName: string }
  | { kind: 'adding'; bankName: string }
  /** Moving from an older account: the bank's name for it is somebody else's. */
  | { kind: 'another_name'; bankName: string };
export type Wrong = {
  first?: string;
  last?: string;
  bank?: string;
  number?: string;
  code?: string;
};

const wordsFor = (result: { code: string; message?: string }) =>
  result.code === 'PROVIDER_OUTCOME_UNKNOWN'
    ? STILL_WAITING
    : SERVER_WORDS.has(result.code) && result.message
      ? result.message
      : bankFormMessage(result.code);
const stopsMove = (code: string) =>
  (COLLECT_MOVE_BLOCKS as readonly string[]).includes(code);
const validPart = (value: string) =>
  collectLegalNameSchema.shape.first.safeParse(value).success;

/**
 * Their name as their bank has it, the bank and the number; TipMe shows the bank's name for the account
 * ("Is this you?"), they confirm, a code from their email proves it is them, and the names are compared.
 * The steps, requests and refusals are the website's (withdraw/collect-bank-form.tsx).
 */
export function useCollectBank({
  bank,
  read,
  onAdded,
  onNewCode,
  move,
}: {
  bank: CollectBankView | null;
  /** The status read `bank` came from: a new object for each read, even when `bank` is unchanged. */
  read: object | null;
  onAdded: (state: CollectBankState | null) => void;
  /** Another code is on its way. */
  onNewCode: () => void;
  /**
   * Someone on an older account takes up the offer to move here by adding the bank. `onRefused` reads the
   * offer again when something stops it.
   */
  move?: { id: string; onRefused: () => void };
}) {
  const [step, setStep] = useState<CollectStep>({ kind: 'details' });
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState<Wrong>({});
  // A refusal the person can recover from, under the form.
  const [error, setError] = useState('');
  // What the last add answered, until the page's next read arrives, which always wins. `over` is null
  // until the answer is first drawn: a read answered in the same instant is older than it.
  const [added, setAdded] = useState<{
    state: CollectBankState;
    over: object | null;
  } | null>(null);
  // One request per tap: a second tap while one is on its way does nothing.
  const inFlight = useRef(false);
  // Bumped on each refusal at a field, so the first one marked takes the keyboard.
  const [refused, setRefused] = useState(0);
  const refuse = (at: Wrong) => {
    setWrong(at);
    setRefused((n) => n + 1);
  };

  if (added && added.over === null) setAdded({ ...added, over: read });
  else if (added && read !== added.over) {
    setAdded(null);
    // Answered as being checked, and now no bank at all: it was refused, and a refused bank is never
    // kept. Said at the account number, as a mismatch at the add is.
    if (bank === null && added.state !== 'verified') {
      setStep({ kind: 'details' });
      setWrong({ number: COLLECT_COPY.nameMismatch });
      setRefused((n) => n + 1);
    }
  }
  const state =
    (added && read === added.over ? added.state : null) ?? bank?.state ?? null;

  const toDetails = () => {
    setStep({ kind: 'details' });
    setCode('');
  };
  const once = async (run: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      await run();
    } finally {
      inFlight.current = false;
    }
  };
  const legalName = { first: first.trim(), last: last.trim() };
  const taking = move ? { moveId: move.id } : {};

  const lookUp = () =>
    once(async () => {
      const at: Wrong = {
        ...(validPart(first) ? {} : { first: COLLECT_COPY.firstNameMissing }),
        ...(validPart(last) ? {} : { last: COLLECT_COPY.lastNameMissing }),
        ...(bankCode ? {} : { bank: 'Choose your bank.' }),
        ...(/^\d{10}$/.test(accountNumber) ? {} : { number: NUMBER_SHORT }),
      };
      setError('');
      if (Object.keys(at).length > 0) return refuse(at);
      setWrong({});
      setStep({ kind: 'looking' });
      const result = await apiFetch<CollectBankLookupResponse>(
        '/v1/me/collect/bank/lookup',
        {
          method: 'POST',
          body: { legalName, bankCode, accountNumber, ...taking },
        },
      );
      if (result.ok)
        return setStep({ kind: 'confirm', bankName: result.data.bankName });
      setStep({ kind: 'details' });
      if (result.code === 'BANK_NAME_UNKNOWN')
        refuse({ number: result.message ?? COLLECT_COPY.accountNotFound });
      else if (result.code === 'RATE_LIMITED') setError(CHECKS_USED);
      else {
        setError(wordsFor(result));
        if (stopsMove(result.code)) move?.onRefused();
      }
    });

  const sendCode = (bankName: string) =>
    once(async () => {
      const again = step.kind === 'code';
      setStep({ kind: 'sending', bankName, again });
      setError('');
      const result = await apiFetch('/v1/me/payout-destination/code', {
        method: 'POST',
      });
      if (!result.ok) {
        setStep({ kind: 'confirm', bankName });
        setError(bankFormMessage(result.code, result.retryAfterSeconds));
        return;
      }
      setCode('');
      setWrong({});
      setStep({ kind: 'code', bankName });
      if (again) onNewCode();
    });

  /** `typed`: the six digits, when they are sent as the last one is typed. */
  const add = (bankName: string, typed = code) =>
    once(async () => {
      if (!/^\d{6}$/.test(typed)) return refuse({ code: CODE_SHORT });
      setWrong({});
      setError('');
      setStep({ kind: 'adding', bankName });
      const result = await apiFetch<CollectBankAddResponse>(
        '/v1/me/collect/bank',
        {
          method: 'POST',
          body: {
            legalName,
            bankCode,
            accountNumber,
            confirmed: true,
            emailCode: typed,
            ...taking,
          },
        },
      );
      if (result.ok) {
        setAdded({ state: result.data.state, over: null });
        window.dispatchEvent(new Event(COLLECT_BANK_CHANGED));
        onAdded(result.data.state);
        return;
      }
      // Refused before the code was spent: said at the number, and the code stays.
      if (result.code === 'BANK_NAME_UNKNOWN') {
        setStep({ kind: 'details' });
        return refuse({
          number: result.message ?? COLLECT_COPY.accountNotFound,
        });
      }
      setCode('');
      // A wrong or late code spends nothing: try again here.
      if (CODE_REFUSALS.has(result.code)) {
        setStep({ kind: 'code', bankName });
        return refuse({ code: bankFormMessage(result.code) });
      }
      setStep({ kind: 'details' });
      if (result.code === 'NAME_MISMATCH' && move) {
        setAccountNumber('');
        return setStep({ kind: 'another_name', bankName });
      }
      if (result.code === 'NAME_MISMATCH')
        return refuse({ number: COLLECT_COPY.nameMismatch });
      // No answer: whether it was added is unknown, so the page reads where it stands.
      if (result.status === 0 || result.status >= 500) {
        window.dispatchEvent(new Event(COLLECT_BANK_CHANGED));
        onAdded(null);
      }
      setError(addFailureWords(result.code, wordsFor(result)));
      if (stopsMove(result.code)) move?.onRefused();
    });

  const change =
    (field: keyof Wrong, set: Dispatch<string>) => (value: string) => {
      set(value);
      setWrong((was) => ({ ...was, [field]: undefined }));
    };
  return {
    step,
    /** What the bank there is, or the last add, is at. */
    state,
    first,
    last,
    bankCode,
    accountNumber,
    code,
    wrong,
    error,
    refused,
    setFirst: change('first', setFirst),
    setLast: change('last', setLast),
    setBankCode: change('bank', setBankCode),
    setAccountNumber: change('number', setAccountNumber),
    setCode: (digits: string) => {
      setCode(digits);
      setWrong({});
    },
    toDetails,
    /** From the code's page back to "Is this you?". */
    toConfirm: () => {
      if (step.kind !== 'code') return;
      setStep({ kind: 'confirm', bankName: step.bankName });
      setCode('');
      setWrong({});
    },
    lookUp,
    sendCode,
    add,
  };
}

/* ---------- everyone else ---------- */

/**
 * The bank, the number, the name the bank has for it (typed only when the bank gives none), and a code
 * from the owner's email. A business's money uses the same steps with its own `path` and `nameFromBank`
 * (its bank account takes only the bank's own name). The rules are the website's get-paid-card.tsx.
 */
export function useDirectBank({
  path,
  nameFromBank = false,
  onSaved,
  onHeld,
  onNewCode,
}: {
  path: string;
  nameFromBank?: boolean;
  onSaved: () => void;
  /** Bank changes are paused: until when is read again. */
  onHeld: () => void;
  onNewCode: () => void;
}) {
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [typedName, setTypedName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Every name check made here, by bank and number, so a pair is never checked twice: only 10 a day are
  // allowed. Its keys hold the full account number, so it is never drawn, stored or logged.
  const [checks] = useState(() => new NameChecks());
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const key = nameCheckKey(bankCode, accountNumber);
  const run = useCallback(
    async (claimed: string, bank: string, number: string) => {
      redraw();
      const result = await apiFetch<PayoutBankResolveResponse>(
        `${path}/resolve`,
        { method: 'POST', body: { bankCode: bank, accountNumber: number } },
      );
      // Stored for its own pair: a late answer never shows against a newer number.
      checks.finish(
        claimed,
        !result.ok
          ? { kind: 'failed', code: result.code }
          : result.data.resolved
            ? { kind: 'found', accountName: result.data.accountName }
            : { kind: 'not_found' },
      );
      redraw();
    },
    [checks, path],
  );
  useEffect(() => {
    if (checks.claim(key)) void run(key, bankCode, accountNumber);
  }, [checks, key, bankCode, accountNumber, run]);
  const check = checks.view(key);

  const typing = check.kind === 'not_found' && !nameFromBank;
  const accountName =
    check.kind === 'found' ? check.accountName : typing ? typedName.trim() : '';
  const sendCode = async () => {
    if (busy) return;
    if (!accountName) return setError('Enter the name on the account.');
    setBusy(true);
    setError('');
    const result = await apiFetch(`${path}/code`, { method: 'POST' });
    setBusy(false);
    if (!result.ok)
      return setError(bankFormMessage(result.code, result.retryAfterSeconds));
    setCode('');
    if (step === 'code') onNewCode();
    else setStep('code');
  };
  /** `typed`: the six digits, when they are sent as the last one is typed. */
  const save = async (typed = code) => {
    if (busy) return;
    if (!/^\d{6}$/.test(typed)) return setError(CODE_SHORT);
    setBusy(true);
    setError('');
    const result = await apiFetch<PayoutDestinationView | null>(path, {
      method: 'PUT',
      body: { bankCode, accountNumber, accountName, emailCode: typed },
    });
    setBusy(false);
    if (result.ok) return onSaved();
    setCode('');
    if (result.code === 'BANK_CHANGE_HELD') onHeld();
    // A wrong, late or locked code spends nothing: the code step stays, with its own words.
    if (CODE_REFUSALS.has(result.code))
      return setError(bankFormMessage(result.code));
    // The code is spent once it is right, so another try needs a new one.
    setError(
      `${bankFormMessage(result.code)} You’ll need a new code to try again.`,
    );
    setStep('details');
  };
  return {
    step,
    bankCode,
    setBankCode,
    accountNumber,
    setAccountNumber,
    typedName,
    setTypedName,
    /** The bank gave no name for this number: it is typed. */
    typing,
    accountName,
    check,
    checkAgain: () => {
      if (checks.retry(key)) void run(key, bankCode, accountNumber);
    },
    code,
    setCode,
    busy,
    error,
    toDetails: () => {
      setStep('details');
      setCode('');
      setError('');
    },
    sendCode,
    save,
  };
}
