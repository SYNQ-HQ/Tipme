import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  GivingOrganisationDetail,
  OrganisationBankView,
} from '@tipme/contracts';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { useSettlementBank } from '@/app/dashboard/giving/sections/use-settlement-bank';
import type { BankHandle } from '@/lib/giving/giving-settlement-api';
import { bankCardState, bankRefusal } from '@/lib/giving/settlement-bank';
import { bankNote } from '@/lib/redesign-giving-money';
import { bankLabel } from '@/lib/withdrawal-bank';
import { Field, type InputHandle } from '~/ui/field';
import { Icon } from '~/ui/icon';
import { Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { BankField } from '~/withdraw/bank-picker';
import { DigitsField } from '~/withdraw/digits-field';
import { Pairbtns, PRESSED, SheetActs, Soft, Strong } from './parts';

const WORDS = GIVING_SETTLEMENT_COPY.bank;

/** The organisation's bank and whether its form is open. The steps and rules are the website's hook. */
export function useGivingBank(
  organisation: GivingOrganisationDetail,
  bank: BankHandle,
  toBank: boolean,
) {
  // The address asks for the form, until it is closed.
  const [asked, setAsked] = useState<boolean | 'if-none'>(
    toBank ? 'if-none' : false,
  );
  const [saved, setSaved] = useState<OrganisationBankView | null>(null);
  // When the page was opened: what "tomorrow" is measured from.
  const [now, setNow] = useState(() => Date.now());
  const form = useSettlementBank(organisation, {
    ...bank,
    set: (next) => {
      bank.set(next);
      setNow(Date.now());
      setSaved(next);
    },
  });
  const none = form.read.kind === 'ready' && form.state.kind === 'none';
  return {
    form,
    now,
    saved,
    shown:
      asked === true ||
      saved !== null ||
      (asked === 'if-none' && none && form.mayChange),
    open: () => {
      if (!none) form.startChange();
      setAsked(true);
    },
    close: () => {
      form.cancelChange();
      setAsked(false);
      setSaved(null);
    },
    /** Another account: the form again, empty. */
    again: () => {
      form.cancelChange();
      if (!none) form.startChange();
    },
  };
}
type Ours = ReturnType<typeof useGivingBank>;

/** Adding or changing the bank: the account and its name, the emailed code, saved. */
export function GivingBankSheet({
  ours,
  online,
}: {
  ours: Ours;
  online: boolean;
}) {
  const { form, saved, shown, close } = ours;
  const title = saved
    ? 'Bank account saved'
    : form.step === 'code'
      ? 'Check your email'
      : form.state.kind === 'none'
        ? 'Add bank account'
        : 'Change bank account';
  return (
    <Sheet
      open={shown}
      title={title}
      busy={form.busy}
      onClose={close}
      testID="giving-bank"
    >
      {saved ? (
        <Saved saved={saved} now={ours.now} onClose={close} />
      ) : form.step === 'code' ? (
        <Code ours={ours} online={online} />
      ) : (
        <Account ours={ours} online={online} />
      )}
    </Sheet>
  );
}

function Saved({
  saved,
  now,
  onClose,
}: {
  saved: OrganisationBankView;
  now: number;
  onClose: () => void;
}) {
  const note = bankNote(bankCardState(saved, now), now);
  return (
    <>
      <Soft>
        <Strong>{bankLabel(saved)}</Strong>
      </Soft>
      <Soft>
        {note ? `${note.title}. ${note.words}` : 'Gifts are paid out to it.'}
      </Soft>
      <SheetActs>
        <Button label="Done" full onPress={onClose} />
      </SheetActs>
    </>
  );
}

function Code({ ours, online }: { ours: Ours; online: boolean }) {
  const { form, again } = ours;
  const { busy } = form;
  const input = useRef<InputHandle>(null);
  useEffect(() => input.current?.focus(), []);
  const save = () => void form.save(PRESSED);
  return (
    <>
      <Soft>
        {`Enter the 6 digits we sent you to save this bank account, ending ${form.accountNumber.slice(-4)}.`}
      </Soft>
      <DigitsField
        ref={input}
        label="6-digit code"
        length={6}
        value={form.code}
        onChange={form.typeCode}
        onSubmit={save}
        problem={form.codeError}
      />
      <Problem>{form.error}</Problem>
      <SheetActs>
        <Button
          label={online ? 'Save bank account' : 'Save when you’re back online'}
          full
          busy={busy}
          disabled={!online}
          onPress={save}
        />
      </SheetActs>
      {form.resent && <Soft>We’ve sent a new code.</Soft>}
      <Pairbtns>
        <Button
          label="Change account"
          kind="quiet"
          small
          disabled={busy}
          onPress={again}
        />
        <Button
          label="New code"
          kind="quiet"
          small
          disabled={busy || !online}
          onPress={() => void form.sendCode()}
        />
      </Pairbtns>
    </>
  );
}

function Account({ ours: { form }, online }: { ours: Ours; online: boolean }) {
  const t = useTheme();
  const { banks, accountNumber, bankCode, nameCheck, busy } = form;
  const found = nameCheck.kind === 'found';
  const again =
    nameCheck.kind === 'failed' && nameCheck.code !== 'RATE_LIMITED';
  return (
    <>
      {form.refused && accountNumber === '' && (
        <Problem>{WORDS.refused.body}</Problem>
      )}
      <BankField
        list={{ banks, failed: false, retrying: false }}
        value={bankCode}
        disabled={busy}
        problem={
          accountNumber.length === 10 && !bankCode
            ? WORDS.chooseBank
            : undefined
        }
        onChange={form.setBankCode}
      />
      <Field
        label="Account number"
        keyboardType="number-pad"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        value={accountNumber}
        editable={!busy}
        problem={form.numberError}
        onBlur={form.leaveNumber}
        onChangeText={form.typeNumber}
      />
      {nameCheck.kind === 'checking' ? (
        <Soft>Asking the bank for the name…</Soft>
      ) : found ? (
        <View
          style={[styles.found, { backgroundColor: t.sheetTile }]}
          accessible
          accessibilityLiveRegion="polite"
        >
          <View style={styles.tick}>
            <Icon name="check" color={BRAND.white} size={16} width={3} />
          </View>
          <View style={styles.grow}>
            <Txt kind="tiny" color={t.sheetQuiet}>
              Name on the account
            </Txt>
            <Txt kind="strong" color={t.sheetInk}>
              {nameCheck.accountName}
            </Txt>
          </View>
        </View>
      ) : nameCheck.kind === 'not_found' ? (
        <Problem>{WORDS.notFound}</Problem>
      ) : nameCheck.kind === 'failed' ? (
        <Problem>{bankRefusal(nameCheck.code)}</Problem>
      ) : (
        <Soft>It must be in your registered name.</Soft>
      )}
      <Problem>{form.error}</Problem>
      <SheetActs>
        {again ? (
          <Button
            label="Check again"
            full
            disabled={!online}
            onPress={form.checkAgain}
          />
        ) : (
          <Button
            label={
              !online
                ? 'Continue when you’re back online'
                : found
                  ? 'Email me a code'
                  : 'Continue'
            }
            full
            busy={busy}
            disabled={!online || (!found && accountNumber.length === 10)}
            onPress={() => (found ? void form.sendCode() : form.leaveNumber())}
          />
        )}
      </SheetActs>
    </>
  );
}

const styles = StyleSheet.create({
  found: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
    padding: 14,
    borderRadius: 16,
  },
  tick: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND.purple,
  },
  grow: { flex: 1, minWidth: 0 },
});
