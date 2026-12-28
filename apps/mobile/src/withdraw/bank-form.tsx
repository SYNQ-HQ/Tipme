import {
  useCallback,
  useEffect,
  useEffectEvent,
  useReducer,
  useRef,
  useState,
  type Ref,
} from 'react';
import {
  collectLegalNameSchema,
  type CollectBankAddResponse,
  type CollectBankLookupResponse,
  type CollectBankState,
  type CollectBankView,
  type CollectStatusView,
  type OwnPayoutDestinationState,
  type PayoutBankResolveResponse,
  type PayoutDestinationView,
} from '@tipme/contracts';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { useCollectStatus } from '@/components/dashboard/collect-status';
import { usePanel } from '@/components/dashboard/use-panel';
import { bankFormMessage } from '@/lib/bank-form-words';
import { addFailureWords } from '@/lib/collect-bank-add-words';
import { NameChecks, nameCheckKey } from '@/lib/name-check';
import { COLLECT_BANK_CHANGED } from '@/lib/owner-attention';
import type { PayoutBanksState } from '@/lib/payout-banks';
import { whenAt } from '@/lib/redesign-withdraw';
import { apiFetch } from '@/lib/session-client';
import { usePayoutBanks } from '@/lib/use-payout-banks';
import { Field, type InputHandle } from '~/ui/field';
import { Bones, Problem, Slip } from '~/ui/parts';
import { Button } from '~/ui/press';
import { say } from '~/ui/toast';
import { BankField } from './bank-picker';
import { DigitsField } from './digits-field';
import { Acts, Heading, Quiet, useReadOut } from './parts';

const NEW_CODE = 'We’ve sent a new code.';
const CODE_SHORT = 'Enter the 6-digit code from your email.';
const NUMBER_SHORT = 'Enter your 10-digit account number.';
const CHECKS_USED = 'You’ve used today’s account checks. Try again tomorrow.';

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
const STILL_WAITING =
  'We’re still waiting to hear back. Check again in a few minutes.';

const digitsOf = (text: string) => text.replace(/\D/g, '');

/**
 * Adding or changing the bank account withdrawals go to, for Settings. A person TipMe collects for gives
 * their name and has it checked; everyone else sees the name their bank has for the number.
 */
export function BankForm({
  onSaved,
  onCancel,
}: {
  onSaved: () => void;
  onCancel: () => void;
}) {
  const { collect, known, failed, reload } = useCollectStatus();
  if (failed) return <NotLoaded onRetry={reload} />;
  if (!known)
    return (
      <Bones on="sheet" label="Checking your bank account" heights={[54, 54]} />
    );
  if (!collect) return <DirectBankForm onSaved={onSaved} onCancel={onCancel} />;
  return (
    <CollectBank
      collect={collect}
      reload={reload}
      onSaved={onSaved}
      onCancel={onCancel}
    />
  );
}

/** Which bank is settled, or null: none, one still being checked, or one to be added again. */
const settledBank = ({ bank, readdBank }: CollectStatusView) =>
  bank?.state === 'verified' && !readdBank
    ? `${bank.bankName} ${bank.last4}`
    : null;

/** Adding a first bank until it is settled, or changing a settled one under the same locked name. */
function CollectBank({
  collect,
  reload,
  onSaved,
  onCancel,
}: {
  collect: CollectStatusView;
  reload: () => Promise<void>;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const { state: bankList, retry } = usePayoutBanks();
  const settled = settledBank(collect);
  // The bank there was when this opened: the form for a new one starts empty while it is still the one.
  const [before] = useState(settled);
  const changing = settled !== null && settled === before;
  const told = useRef(false);
  const done = useEffectEvent(() => {
    if (told.current) return;
    told.current = true;
    onSaved();
  });
  // Settled by a read: the check has passed, or a change whose answer was lost had arrived.
  const settledNow = settled !== null && !changing;
  useEffect(() => {
    if (settledNow) done();
  }, [settledNow]);
  const [accepted, setAccepted] = useState(false);
  useEffect(() => {
    if (accepted) done();
  }, [accepted]);
  return (
    <>
      <CollectBankForm
        bank={changing || collect.readdBank ? null : collect.bank}
        read={collect}
        bankList={bankList}
        onRetryBanks={retry}
        onCheckAgain={reload}
        onAdded={(state) => {
          void reload();
          // No state: nobody has answered, so nothing says it is saved and the form keeps its words.
          if (state === 'verified' || (changing && state !== null))
            setAccepted(true);
        }}
      />
      {changing && (
        <Acts>
          <Button
            full
            kind="quiet"
            label="Keep my current account"
            onPress={onCancel}
          />
        </Acts>
      )}
    </>
  );
}

function NotLoaded({ onRetry }: { onRetry: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Slip title="Couldn’t load your bank account">Please try again.</Slip>
      <Button
        full
        kind="quiet"
        label="Try again"
        busy={busy}
        onPress={() => {
          setBusy(true);
          void onRetry().finally(() => setBusy(false));
        }}
      />
    </>
  );
}

/* ---------- a person TipMe collects for ---------- */

type Step =
  | { kind: 'details' }
  | { kind: 'looking' }
  | { kind: 'confirm'; bankName: string }
  | { kind: 'sending'; bankName: string }
  | { kind: 'code'; bankName: string }
  | { kind: 'adding' };
type Wrong = {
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
const validPart = (value: string) =>
  collectLegalNameSchema.shape.first.safeParse(value).success;

/** The same line while the bank is checked and after, until it ends. */
function Checking() {
  useReadOut(COLLECT_COPY.checking);
  return <Quiet>{COLLECT_COPY.checking}</Quiet>;
}

/**
 * Their name as their bank has it, the bank and the number; TipMe shows the bank's name for the account
 * ("Is this you?"), they confirm, a code from their email proves it is them, and the names are compared.
 * The steps, requests and refusals are the website's (withdraw/collect-bank-form.tsx).
 */
export function CollectBankForm({
  bank,
  read,
  bankList,
  onRetryBanks,
  onAdded,
  onCheckAgain,
}: {
  bank: CollectBankView | null;
  /** The status read `bank` came from: a new object for each read, even when `bank` is unchanged. */
  read: object;
  bankList: PayoutBanksState;
  onRetryBanks: () => void;
  onAdded: (state: CollectBankState | null) => void;
  onCheckAgain: () => Promise<void>;
}) {
  const [step, setStep] = useState<Step>({ kind: 'details' });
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
  const [checkingAgain, setCheckingAgain] = useState(false);
  // One request per tap: a second tap while one is on its way does nothing.
  const inFlight = useRef(false);
  const firstField = useRef<InputHandle>(null);
  const lastField = useRef<InputHandle>(null);
  const numberField = useRef<InputHandle>(null);
  const codeField = useRef<InputHandle>(null);
  // Bumped on each refusal at a field, so the first one marked takes the keyboard.
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    if (step.kind === 'code') codeField.current?.focus();
  }, [step.kind]);
  const marked = useRef(wrong);
  useEffect(() => {
    marked.current = wrong;
  });
  useEffect(() => {
    if (refused === 0) return;
    const at = marked.current;
    const field = at.first
      ? firstField
      : at.last
        ? lastField
        : at.code
          ? codeField
          : at.number && !at.bank
            ? numberField
            : null;
    field?.current?.focus();
  }, [refused]);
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
  if (state === 'manual_review')
    return (
      <Slip title={COLLECT_COPY.manualCheck}>
        {bank && `${bank.bankName} ••${bank.last4}`}
      </Slip>
    );
  if (state === 'checking')
    return (
      <>
        <Checking />
        <Acts>
          <Button
            full
            kind="quiet"
            label="Check again"
            busy={checkingAgain}
            onPress={() => {
              setCheckingAgain(true);
              void onCheckAgain().finally(() => setCheckingAgain(false));
            }}
          />
        </Acts>
      </>
    );
  if (state === 'verified') return <Slip title={COLLECT_COPY.verified} />;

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
        { method: 'POST', body: { legalName, bankCode, accountNumber } },
      );
      if (result.ok)
        return setStep({ kind: 'confirm', bankName: result.data.bankName });
      setStep({ kind: 'details' });
      if (result.code === 'BANK_NAME_UNKNOWN')
        refuse({ number: result.message ?? COLLECT_COPY.accountNotFound });
      else if (result.code === 'RATE_LIMITED') setError(CHECKS_USED);
      else setError(wordsFor(result));
    });

  const sendCode = (bankName: string) =>
    once(async () => {
      const again = step.kind === 'code';
      setStep({ kind: 'sending', bankName });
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
      if (again) say(NEW_CODE);
    });

  const add = (bankName: string) =>
    once(async () => {
      if (!/^\d{6}$/.test(code)) return refuse({ code: CODE_SHORT });
      setWrong({});
      setError('');
      setStep({ kind: 'adding' });
      const result = await apiFetch<CollectBankAddResponse>(
        '/v1/me/collect/bank',
        {
          method: 'POST',
          body: {
            legalName,
            bankCode,
            accountNumber,
            confirmed: true,
            emailCode: code,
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
      if (result.code === 'NAME_MISMATCH')
        return refuse({ number: COLLECT_COPY.nameMismatch });
      // No answer: whether it was added is unknown, so the page reads where it stands.
      if (result.status === 0 || result.status >= 500) {
        window.dispatchEvent(new Event(COLLECT_BANK_CHANGED));
        onAdded(null);
      }
      setError(addFailureWords(result.code, wordsFor(result)));
    });

  // Still waiting is no refusal: it may have been added, so it doesn't say "Not added".
  const errorSlip = error ? (
    <ErrorSlip
      title={error === STILL_WAITING ? 'Still waiting' : 'Not added'}
      text={error}
    />
  ) : null;

  if (step.kind === 'adding') return <Checking />;
  if (step.kind === 'details' || step.kind === 'looking') {
    const looking = step.kind === 'looking';
    const change =
      (field: keyof Wrong, set: (value: string) => void) => (value: string) => {
        set(value);
        setWrong((was) => ({ ...was, [field]: undefined }));
      };
    return (
      <>
        <Quiet>{COLLECT_COPY.withdrawOwnName}</Quiet>
        <Quiet>{COLLECT_COPY.nameHint}</Quiet>
        <Field
          ref={firstField}
          label="First name"
          autoComplete="given-name"
          textContentType="givenName"
          autoCapitalize="words"
          maxLength={60}
          value={first}
          editable={!looking}
          problem={wrong.first}
          onChangeText={change('first', setFirst)}
        />
        <Field
          ref={lastField}
          label="Last name"
          autoComplete="family-name"
          textContentType="familyName"
          autoCapitalize="words"
          maxLength={60}
          value={last}
          editable={!looking}
          problem={wrong.last}
          onChangeText={change('last', setLast)}
        />
        <BankField
          list={bankList}
          onRetry={onRetryBanks}
          value={bankCode}
          disabled={looking}
          problem={wrong.bank}
          onChange={change('bank', setBankCode)}
        />
        <NumberField
          ref={numberField}
          value={accountNumber}
          editable={!looking}
          problem={wrong.number}
          onChange={change('number', setAccountNumber)}
        />
        {looking && <Quiet>{COLLECT_COPY.findingAccount}</Quiet>}
        <Acts>
          <Button
            full
            label="Continue"
            busy={looking}
            disabled={bankList.banks === null}
            onPress={() => void lookUp()}
          />
        </Acts>
        {errorSlip}
      </>
    );
  }
  const { bankName } = step;
  if (step.kind === 'code')
    return (
      <>
        <Heading>{COLLECT_COPY.nameConfirm(bankName)}</Heading>
        <Quiet>
          We’ve sent a code to your email. Enter it to add your bank details.
        </Quiet>
        <DigitsField
          ref={codeField}
          label="6-digit code"
          length={6}
          value={code}
          problem={wrong.code ?? ''}
          onChange={(digits) => {
            setCode(digits);
            setWrong({});
          }}
          onSubmit={() => void add(bankName)}
        />
        <Acts>
          <Button
            full
            label="Add bank account"
            onPress={() => void add(bankName)}
          />
          <Button
            full
            kind="quiet"
            label="Send a new code"
            onPress={() => void sendCode(bankName)}
          />
          <Button full kind="quiet" label="Change" onPress={toDetails} />
        </Acts>
        {errorSlip}
      </>
    );
  const sending = step.kind === 'sending';
  return (
    <>
      <Quiet>{COLLECT_COPY.withdrawOwnName}</Quiet>
      <IsThisYou name={bankName} />
      <Acts>
        <Button
          full
          label="Confirm"
          busy={sending}
          onPress={() => void sendCode(bankName)}
        />
        <Button
          full
          kind="quiet"
          label="Change"
          disabled={sending}
          onPress={toDetails}
        />
      </Acts>
      {errorSlip}
    </>
  );
}

function IsThisYou({ name }: { name: string }) {
  const question = COLLECT_COPY.nameConfirm(name);
  useReadOut(question);
  return <Heading>{question}</Heading>;
}

function ErrorSlip({ title, text }: { title: string; text: string }) {
  return (
    <Slip title={title}>
      <Problem>{text}</Problem>
    </Slip>
  );
}

function NumberField({
  ref,
  value,
  editable,
  problem,
  hint,
  onChange,
  onBlur,
}: {
  ref?: Ref<InputHandle>;
  value: string;
  editable: boolean;
  problem?: string;
  hint?: string;
  onChange: (digits: string) => void;
  onBlur?: () => void;
}) {
  return (
    <Field
      ref={ref}
      label="Account number"
      digits
      keyboardType="number-pad"
      inputMode="numeric"
      autoComplete="off"
      importantForAutofill="no"
      maxLength={10}
      value={value}
      editable={editable}
      hint={hint}
      problem={problem}
      onBlur={onBlur}
      onChangeText={(text) => onChange(digitsOf(text))}
    />
  );
}

/* ---------- everyone else ---------- */

/**
 * The bank, the number, the name the bank has for it (typed only when the bank gives none), and a code
 * from the owner's email. A business's money uses the same form with its own `path` and `nameFromBank`
 * (its bank account takes only the bank's own name). The rules are the website's get-paid-card.tsx.
 */
export function DirectBankForm({
  onSaved,
  onCancel,
  path = '/v1/me/payout-destination',
  nameFromBank = false,
}: {
  onSaved: () => void;
  onCancel: () => void;
  path?: string;
  nameFromBank?: boolean;
}) {
  const own = usePanel<OwnPayoutDestinationState>(path, { resync: false });
  const { state: bankList, retry: retryBanks } = usePayoutBanks();
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [numberError, setNumberError] = useState('');
  const [typedName, setTypedName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const codeField = useRef<InputHandle>(null);
  useEffect(() => {
    if (step === 'code') codeField.current?.focus();
  }, [step]);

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
  useReadOut(
    check.kind === 'checking'
      ? 'Checking the name at your bank…'
      : check.kind === 'found'
        ? `Name on the account: ${check.accountName}`
        : '',
  );

  if (!own.data)
    return own.error ? (
      <NotLoaded onRetry={own.reload} />
    ) : (
      <Bones on="sheet" label="Checking your bank account" heights={[54, 54]} />
    );
  const { destination, bankChangesFrom } = own.data;
  if (bankChangesFrom)
    return (
      <Slip title="Bank changes are paused for now">
        {`You changed your sign-in email recently, so for your security your bank account can’t be added or changed until ${whenAt(bankChangesFrom)}.${
          destination?.status === 'usable'
            ? ` Withdrawals keep going to ${destination.bankName} ••${destination.last4}.`
            : ''
        }`}
      </Slip>
    );
  const kept = destination !== null && destination.status !== 'rejected';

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
    if (step === 'code') say(NEW_CODE);
    else setStep('code');
  };
  const save = async () => {
    if (busy) return;
    if (!/^\d{6}$/.test(code)) return setError(CODE_SHORT);
    setBusy(true);
    setError('');
    const result = await apiFetch<PayoutDestinationView | null>(path, {
      method: 'PUT',
      body: { bankCode, accountNumber, accountName, emailCode: code },
    });
    setBusy(false);
    if (result.ok) return onSaved();
    setCode('');
    if (result.code === 'BANK_CHANGE_HELD') void own.reload();
    // A wrong, late or locked code spends nothing: the code step stays, with its own words.
    if (CODE_REFUSALS.has(result.code))
      return setError(bankFormMessage(result.code));
    // The code is spent once it is right, so another try needs a new one.
    setError(
      `${bankFormMessage(result.code)} You’ll need a new code to try again.`,
    );
    setStep('details');
  };
  const wrong = error ? <ErrorSlip title="Not saved" text={error} /> : null;

  if (step === 'code')
    return (
      <>
        <Quiet>
          We’ve sent a code to your email. Enter it to save this bank account.
        </Quiet>
        <DigitsField
          ref={codeField}
          label="6-digit code"
          length={6}
          value={code}
          onChange={setCode}
          onSubmit={() => void save()}
          problem=""
        />
        {wrong}
        <Acts>
          <Button
            full
            label={busy ? 'Saving…' : 'Save bank account'}
            busy={busy}
            onPress={() => void save()}
          />
          <Button
            full
            kind="quiet"
            label="Send a new code"
            disabled={busy}
            onPress={() => void sendCode()}
          />
          <Button
            full
            kind="quiet"
            label="Cancel"
            disabled={busy}
            onPress={() => {
              if (kept) return onCancel();
              setStep('details');
              setCode('');
              setError('');
            }}
          />
        </Acts>
      </>
    );
  const count = accountNumber.length;
  return (
    <>
      {destination?.status === 'rejected' && (
        <Quiet>
          Our payment partner can’t pay to this account. Please add another.
        </Quiet>
      )}
      <BankField
        list={bankList}
        onRetry={retryBanks}
        value={bankCode}
        disabled={busy}
        problem={count === 10 && !bankCode ? 'Choose your bank.' : undefined}
        onChange={setBankCode}
      />
      <NumberField
        value={accountNumber}
        editable={!busy}
        hint={count > 0 && count < 10 ? `${count} of 10` : undefined}
        problem={numberError}
        onBlur={() => {
          if (count > 0 && count < 10) setNumberError(NUMBER_SHORT);
        }}
        onChange={(digits) => {
          setAccountNumber(digits);
          setNumberError('');
        }}
      />
      {check.kind === 'checking' && (
        <Quiet>Checking the name at your bank…</Quiet>
      )}
      {check.kind === 'found' && (
        <Field
          label="Name on the account"
          value={check.accountName}
          editable={false}
        />
      )}
      {check.kind === 'not_found' && nameFromBank && (
        <ErrorSlip
          title="We couldn’t find this account"
          text={bankFormMessage('BANK_NAME_UNKNOWN')}
        />
      )}
      {typing && (
        <Field
          label="Name on the account"
          hint="We couldn’t find this name at the bank. Enter it as your bank shows it."
          autoCapitalize="words"
          maxLength={100}
          value={typedName}
          editable={!busy}
          onChangeText={setTypedName}
        />
      )}
      {check.kind === 'failed' && (
        <ErrorSlip
          title="Not saved"
          text={
            check.code === 'RATE_LIMITED'
              ? CHECKS_USED
              : bankFormMessage(check.code)
          }
        />
      )}
      {wrong}
      <Acts>
        {check.kind === 'failed' && check.code !== 'RATE_LIMITED' && (
          <Button
            full
            kind="quiet"
            label="Check again"
            onPress={() => {
              if (checks.retry(key)) void run(key, bankCode, accountNumber);
            }}
          />
        )}
        {(check.kind === 'found' || typing) && (
          <Button
            full
            label={busy ? 'Sending…' : 'Email me a code'}
            busy={busy}
            onPress={() => void sendCode()}
          />
        )}
        {kept && (
          <Button
            full
            kind="quiet"
            label="Keep my current account"
            disabled={busy}
            onPress={onCancel}
          />
        )}
      </Acts>
    </>
  );
}
