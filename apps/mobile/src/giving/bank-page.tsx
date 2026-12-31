import { useEffect, useEffectEvent, useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { useSettlementBank } from '@/app/dashboard/giving/sections/use-settlement-bank';
import type { BankHandle } from '@/lib/giving/giving-settlement-api';
import { readsOrganisationMoney } from '@/lib/giving/giving-settlement-view';
import { bankCardState, bankRefusal } from '@/lib/giving/settlement-bank';
import { bankNote } from '@/lib/redesign-giving-money';
import { usePayoutBanks } from '@/lib/use-payout-banks';
import { CodeBoxes } from '~/account/code-boxes';
import { PRESSED } from '~/account/form';
import { UnderCode } from '~/account/pieces';
import type { FlowPage } from '~/shell/flow';
import { SheetFlow } from '~/shell/sheet-flow';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Alone, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { BankList } from '~/withdraw/bank-list';
import { NumberPage } from '~/withdraw/bank-pages';
import { Lead } from '~/withdraw/page';
import { inGiving, type InGiving } from './place';

const WORDS = GIVING_SETTLEMENT_COPY.bank;
/** Why the name couldn't be checked. The website's last resort is about saving, which this isn't. */
const unchecked = (code: string) => {
  const words = bankRefusal(code);
  return words === WORDS.refusals.fallback
    ? 'We couldn’t check the name just now. Please try again.'
    : words;
};
type At = 'account' | 'banks' | 'number';

/**
 * An organisation's bank, and the steps that change it, as pages of a flow: which bank, the number and the name
 * the bank gives for it, and the code from the owner's email. The steps and refusals are the website's hook's.
 */
export function useGivingBankPages({
  organisation,
  bank,
  wanted = false,
  onSaved,
}: {
  organisation: GivingOrganisationDetail;
  bank: BankHandle;
  /** Choosing one is the next thing to do: the list is read before it is asked for. */
  wanted?: boolean;
  onSaved?: () => void;
}) {
  const [trail, setTrail] = useState<readonly At[]>([]);
  const [words, setWords] = useState('');
  const { state: list, retry } = usePayoutBanks(wanted || trail.length > 0);
  const form = useSettlementBank(organisation, {
    ...bank,
    set: (next) => {
      bank.set(next);
      setTrail([]);
      buzz.done();
      say('Bank account saved');
      onSaved?.();
    },
  });
  const { step, code, busy, bankCode, accountNumber, nameCheck } = form;
  // The code's last digit saves it; the same six are never sent twice.
  const full = useEffectEvent(
    () => void form.save(PRESSED as Parameters<typeof form.save>[0]),
  );
  useEffect(() => {
    if (code.length === 6) full();
  }, [code]);

  const chosen = list.banks?.find((one) => one.code === bankCode)?.name ?? '';
  const refused = form.refused && accountNumber === '';
  const page: Record<At, () => FlowPage> = {
    account: () => ({
      key: 'bank',
      title: 'Bank account',
      small: true,
      body: (
        <TheBank
          organisation={organisation}
          bank={bank}
          onChange={() => open('banks', trail)}
        />
      ),
    }),
    banks: () => ({
      key: 'banks',
      title: 'Choose bank',
      small: true,
      search: { placeholder: 'Bank name', onChange: setWords },
      body: (
        <BankList
          list={list}
          onRetry={retry}
          words={words}
          value={bankCode}
          onPick={(one) => {
            form.setBankCode(one.code);
            setTrail([...trail, 'number']);
          }}
        />
      ),
    }),
    number: () => ({
      key: 'number',
      title: 'Account number',
      small: true,
      held: busy && step !== 'code',
      body: (
        <NumberPage
          bankName={chosen}
          value={accountNumber}
          onType={form.typeNumber}
          busy={busy}
          wrong={
            refused
              ? WORDS.refused.body
              : step === 'details' && form.error
                ? form.error
                : nameCheck.kind === 'not_found'
                  ? WORDS.notFound
                  : nameCheck.kind === 'failed'
                    ? unchecked(nameCheck.code)
                    : ''
          }
          hint="It must be in your registered name."
          check={nameCheck}
          ready={nameCheck.kind === 'found'}
          onAgain={
            nameCheck.kind === 'failed' && nameCheck.code !== 'RATE_LIMITED'
              ? form.checkAgain
              : undefined
          }
          onContinue={() => void form.sendCode()}
        />
      ),
    }),
  };
  const pages = trail.map((at) => page[at]());
  if (step === 'code')
    pages.push({
      key: 'bank-code',
      title: 'Check your email',
      small: true,
      held: busy,
      body: (
        <Screen>
          <Lead>
            {form.state.kind === 'none'
              ? 'Enter the code to add your bank.'
              : 'Enter the code to change your bank.'}
          </Lead>
          <CodeBoxes value={code} busy={busy} onChange={form.typeCode} />
          <UnderCode
            problem={form.codeError || form.error}
            busy={busy}
            sent={form.resent}
            onAgain={() => void form.sendCode()}
          />
        </Screen>
      ),
    });
  /** The form afresh, after the pages already open. */
  function open(at: 'account' | 'banks', after: readonly At[] = []) {
    setWords('');
    form.cancelChange();
    if (at === 'banks') form.startChange();
    setTrail([...after, at]);
  }
  return {
    pages,
    busy,
    open: (at: 'account' | 'banks') => open(at),
    back: () => {
      if (step !== 'code') return setTrail(trail.slice(0, -1));
      // To the number, with another account to choose.
      form.cancelChange();
      form.startChange();
      setTrail(trail.slice(0, trail.indexOf('banks') + 1));
    },
  };
}

/** The bank there is: what it waits for, and changing it, which only the owner may. */
function TheBank({
  organisation: { name, role, status },
  bank: { read, reload },
  onChange,
}: {
  organisation: GivingOrganisationDetail;
  bank: BankHandle;
  onChange: () => void;
}) {
  // When it was opened: what "tomorrow" is measured from, and what a wait is over by.
  const [now] = useState(() => Date.now());
  if (read.kind !== 'ready')
    return (
      <Screen testID="giving-bank">
        {read.kind === 'failed' ? (
          <LoadFailed onRetry={async () => void (await reload())} />
        ) : (
          <Section>
            <RowBones rows={2} label="Loading your bank account" />
          </Section>
        )}
      </Screen>
    );
  const state = bankCardState(read.bank, now);
  const owner = role === 'owner';
  const paused = status === 'suspended';
  if (state.kind === 'none')
    return (
      <Screen testID="giving-bank">
        <Alone
          top
          icon="bank"
          title={owner ? 'Where should gifts go?' : 'No bank account yet'}
          body={
            owner
              ? 'Add a bank account in your registered name. We check that they match.'
              : WORDS.readOnly.ownerOnly
          }
        >
          {owner && !paused && (
            <Button kind="purple" label="Choose bank" onPress={onChange} />
          )}
        </Alone>
      </Screen>
    );
  const note = bankNote(state, now);
  return (
    <Screen testID="giving-bank" reads={[{ reload }]}>
      <Section
        foot={
          !owner
            ? WORDS.readOnly.ownerOnly
            : paused
              ? `You can’t change it while TipMe has paused ${name}.`
              : undefined
        }
      >
        <ValueRow label="Bank">{state.bankName}</ValueRow>
        <ValueRow label="Account">{`••${state.last4}`}</ValueRow>
      </Section>
      {note && (
        <Notice quiet icon="clock" title={note.title} body={note.words} />
      )}
      {owner && !paused && (
        <Section
          foot={note ? undefined : 'Withdrawals wait 24 hours after a change.'}
        >
          <ListRow title="Change bank account" ink="link" onPress={onChange} />
        </Section>
      )}
    </Screen>
  );
}

/** Where gifts go. */
export const GivingBank = inGiving(
  'Bank account',
  (here) => {
    const { organisation } = here;
    if (organisation.status === 'pending')
      return (
        <Screen title="Bank account" small middle>
          <Alone
            icon="bank"
            title="Your bank comes after our check"
            body="Gifts go to it. You add it once TipMe has checked your details."
          />
        </Screen>
      );
    if (!readsOrganisationMoney(organisation.role))
      return (
        <Screen title="Bank account" small middle>
          <Alone
            icon="lock"
            title="The owner, HQ admins and Finance can see this"
          />
        </Screen>
      );
    return <Bank {...here} />;
  },
  { part: 'money', rows: 2 },
);

function Bank({ organisation, page }: InGiving) {
  const steps = useGivingBankPages({ organisation, bank: page.bank });
  return (
    <SheetFlow
      pages={[
        {
          key: 'main',
          title: 'Bank account',
          small: true,
          body: (
            <TheBank
              organisation={organisation}
              bank={page.bank}
              onChange={() => steps.open('banks')}
            />
          ),
        },
        ...steps.pages,
      ]}
      onBack={steps.back}
    />
  );
}
