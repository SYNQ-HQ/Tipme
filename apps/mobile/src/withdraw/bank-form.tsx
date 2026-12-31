import { useEffect, useEffectEvent, useRef, useState, type Ref } from 'react';
import type {
  CollectBankState,
  CollectBankView,
  CollectStatusView,
  OwnPayoutDestinationState,
} from '@tipme/contracts';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { useCollectStatus } from '@/components/dashboard/collect-status';
import { usePanel } from '@/components/dashboard/use-panel';
import { bankFormMessage } from '@/lib/bank-form-words';
import type { PayoutBanksState } from '@/lib/payout-banks';
import { whenAt } from '@/lib/redesign-withdraw';
import { usePayoutBanks } from '@/lib/use-payout-banks';
import { Field, type InputHandle } from '~/ui/field';
import { Bones, Problem, Slip } from '~/ui/parts';
import { Button } from '~/ui/press';
import { say } from '~/ui/toast';
import { BankField } from './bank-picker';
import { DigitsField } from './digits-field';
import { Acts, Heading, Quiet, useReadOut } from './parts';
import {
  CHECKS_USED,
  digitsOf,
  NEW_CODE,
  NUMBER_SHORT,
  STILL_WAITING,
  useCollectBank,
  useDirectBank,
} from './use-bank-steps';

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

/** The same line while the bank is checked and after, until it ends. */
function Checking() {
  useReadOut(COLLECT_COPY.checking);
  return <Quiet>{COLLECT_COPY.checking}</Quiet>;
}

/** Adding the bank of a person TipMe collects for: the steps and words are useCollectBank()'s. */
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
  const given = useCollectBank({
    bank,
    read,
    onAdded,
    onNewCode: () => say(NEW_CODE),
  });
  const { step, state, wrong, error, refused } = given;
  const [checkingAgain, setCheckingAgain] = useState(false);
  const firstField = useRef<InputHandle>(null);
  const lastField = useRef<InputHandle>(null);
  const numberField = useRef<InputHandle>(null);
  const codeField = useRef<InputHandle>(null);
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
          value={given.first}
          editable={!looking}
          problem={wrong.first}
          onChangeText={given.setFirst}
        />
        <Field
          ref={lastField}
          label="Last name"
          autoComplete="family-name"
          textContentType="familyName"
          autoCapitalize="words"
          maxLength={60}
          value={given.last}
          editable={!looking}
          problem={wrong.last}
          onChangeText={given.setLast}
        />
        <BankField
          list={bankList}
          onRetry={onRetryBanks}
          value={given.bankCode}
          disabled={looking}
          problem={wrong.bank}
          onChange={given.setBankCode}
        />
        <NumberField
          ref={numberField}
          value={given.accountNumber}
          editable={!looking}
          problem={wrong.number}
          onChange={given.setAccountNumber}
        />
        {looking && <Quiet>{COLLECT_COPY.findingAccount}</Quiet>}
        <Acts>
          <Button
            full
            label="Continue"
            busy={looking}
            disabled={bankList.banks === null}
            onPress={() => void given.lookUp()}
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
          value={given.code}
          problem={wrong.code ?? ''}
          onChange={given.setCode}
          onSubmit={() => void given.add(bankName)}
        />
        <Acts>
          <Button
            full
            label="Add bank account"
            onPress={() => void given.add(bankName)}
          />
          <Button
            full
            kind="quiet"
            label="Send a new code"
            onPress={() => void given.sendCode(bankName)}
          />
          <Button full kind="quiet" label="Change" onPress={given.toDetails} />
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
          onPress={() => void given.sendCode(bankName)}
        />
        <Button
          full
          kind="quiet"
          label="Change"
          disabled={sending}
          onPress={given.toDetails}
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

/** Everyone else's, and a business's: the steps and words are useDirectBank()'s. */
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
  const [numberError, setNumberError] = useState('');
  const given = useDirectBank({
    path,
    nameFromBank,
    onSaved,
    onHeld: () => void own.reload(),
    onNewCode: () => say(NEW_CODE),
  });
  const { step, bankCode, accountNumber, typing, check, busy, error } = given;
  const codeField = useRef<InputHandle>(null);
  useEffect(() => {
    if (step === 'code') codeField.current?.focus();
  }, [step]);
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
          value={given.code}
          onChange={given.setCode}
          onSubmit={() => void given.save()}
          problem=""
        />
        {wrong}
        <Acts>
          <Button
            full
            label={busy ? 'Saving…' : 'Save bank account'}
            busy={busy}
            onPress={() => void given.save()}
          />
          <Button
            full
            kind="quiet"
            label="Send a new code"
            disabled={busy}
            onPress={() => void given.sendCode()}
          />
          <Button
            full
            kind="quiet"
            label="Cancel"
            disabled={busy}
            onPress={() => {
              if (kept) return onCancel();
              given.toDetails();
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
        onChange={given.setBankCode}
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
          given.setAccountNumber(digits);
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
          value={given.typedName}
          editable={!busy}
          onChangeText={given.setTypedName}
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
            onPress={given.checkAgain}
          />
        )}
        {(check.kind === 'found' || typing) && (
          <Button
            full
            label={busy ? 'Sending…' : 'Email me a code'}
            busy={busy}
            onPress={() => void given.sendCode()}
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
