import type { ReactElement, ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import {
  PAYMENT_COUNTRIES,
  type BachsPaymentAccountStatus,
  type OwnPayoutDestinationState,
} from '@tipme/contracts';
import {
  COLLECT_COPY,
  COLLECT_NAME_RECHECK_NOTICE,
} from '@tipme/contracts/copy';
import {
  usePaymentAccount,
  type PaymentAccount,
} from '@/app/dashboard/settings/payment-account-card';
import { useCollectStatus } from '@/components/dashboard/collect-status';
import { usePanel } from '@/components/dashboard/use-panel';
import { holderName } from '@/lib/bank-holder-name';
import {
  directGetPaidSteps,
  type DirectBankState,
  type DirectStep,
} from '@/lib/direct-get-paid-steps';
import {
  onboardingRequirements,
  requirementWords,
} from '@/lib/owner-attention';
import { paymentAccountCopy } from '@/lib/payment-account-copy';
import { PRESSED } from '~/account/form';
import { changed } from '~/pad/beside';
import { SheetFlow } from '~/shell/sheet-flow';
import { Icon } from '~/ui/icon';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { LoadFailed, Notice, RowBones } from '~/ui/parts';
import { PullRow } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { BankHeld, useBankPages } from '~/withdraw/bank-pages';
import { useBackFromPartner } from './back-from-partner';
import { Moves } from './moves';

/**
 * Where withdrawals go. Changing it is Withdraw's own steps (withdraw/bank-pages.ios.tsx), so the name check,
 * the codes and the waits are one thing. `linked`: a link came here for the bank itself, so it can be added
 * even before the payment account.
 */
export function BankPage({ linked }: { linked: boolean }) {
  const status = useCollectStatus();
  const own = usePanel<OwnPayoutDestinationState>('/v1/me/payout-destination', {
    resync: false,
  });
  const { collect, known, failed } = status;
  const readAll = async () => {
    await Promise.all([status.reload(), own.reload()]);
  };
  const steps = useBankPages({
    collect,
    reload: status.reload,
    own,
    wanted: false,
    onSaved: () => {
      void readAll();
      changed('/dashboard/more');
      say('Bank account saved');
    },
  });
  // The bank of someone TipMe collects for has its own read; the other says only when it can change.
  const broken = failed || (own.data === null && own.error !== null);
  const change = () => steps.open('banks');
  return (
    <SheetFlow
      pages={[
        {
          key: 'paid',
          title: 'Bank account',
          small: true,
          body: (
            <Screen testID="bank-part" reads={[{ reload: readAll }]}>
              <Moves />
              {broken ? (
                <LoadFailed onRetry={readAll} />
              ) : !known || !own.data ? (
                <Section>
                  <RowBones rows={3} label="Loading your bank account" />
                </Section>
              ) : collect ? (
                <Bank
                  bank={collect.bank}
                  heldUntil={own.data.bankChangesFrom}
                  again={collect.readdBank}
                  checking={
                    !collect.readdBank &&
                    collect.bank !== null &&
                    collect.bank.state !== 'verified'
                  }
                  words={
                    collect.readdBank
                      ? COLLECT_NAME_RECHECK_NOTICE.formLine
                      : collect.bank?.state === 'manual_review'
                        ? COLLECT_COPY.manualCheck
                        : COLLECT_COPY.checking
                  }
                  onChange={change}
                />
              ) : (
                <Direct own={own.data} linked={linked} onChange={change} />
              )}
            </Screen>
          ),
        },
        ...steps.pages,
      ]}
      onBack={steps.back}
    />
  );
}

/** The account there is, and changing it. */
function Bank({
  step,
  bank,
  heldUntil,
  again = false,
  checking = false,
  words,
  onChange,
}: {
  step?: ReactElement;
  bank: { bankName: string; last4: string; accountName?: string | null } | null;
  heldUntil: string | null;
  /** The one there is can't be used: it is added again. */
  again?: boolean;
  checking?: boolean;
  /** About the one being checked, or why it must be added again. */
  words: string;
  /** None: something else comes first. */
  onChange?: () => void;
}) {
  const holder = holderName(bank?.accountName);
  return (
    <>
      {(bank || step) && (
        <Section foot={again && bank ? words : undefined} bad>
          {step}
          {bank && <ValueRow label="Bank">{bank.bankName}</ValueRow>}
          {bank && <ValueRow label="Account">{`••${bank.last4}`}</ValueRow>}
          {bank && holder && <ValueRow label="Name">{holder}</ValueRow>}
        </Section>
      )}
      {checking && (
        <Notice quiet icon="clock" title="Checking your bank" body={words} />
      )}
      {heldUntil ? (
        <BankHeld until={heldUntil} />
      ) : (
        !checking &&
        onChange && (
          <Section>
            <ListRow
              title={
                bank && !again ? 'Change bank account' : 'Add bank account'
              }
              ink="link"
              onPress={onChange}
            />
          </Section>
        )
      )}
    </>
  );
}

/** Before the account is read: nothing about it is said yet. */
const UNREAD = {
  status: null,
  chargesEnabled: false,
  requirementsDue: [] as string[],
};

/**
 * Someone whose tips go to their own payment account: that account, the bank, and who they are, each with
 * where it stands. With no payment account to set up there is only the bank.
 */
function Direct(props: {
  own: OwnPayoutDestinationState;
  linked: boolean;
  onChange: () => void;
}) {
  const visit = useBackFromPartner();
  return <Steps key={visit} {...props} />;
}
function Steps({
  own: { destination, bankChangesFrom },
  linked,
  onChange,
}: {
  own: OwnPayoutDestinationState;
  linked: boolean;
  onChange: () => void;
}) {
  const payment = usePaymentAccount();
  const account = payment.load.kind === 'ready' ? payment.load.account : null;
  const state: DirectBankState = destination?.status ?? 'none';
  const refused = state === 'rejected';
  const [one, two, three] = directGetPaidSteps({
    account: account ?? UNREAD,
    bank: state,
  });
  const steps = account?.enabled === true;
  const bank = (
    <Bank
      step={steps ? <StepRow step={two!} /> : undefined}
      bank={destination}
      heldUntil={bankChangesFrom}
      again={refused}
      checking={state === 'pending_review'}
      words={
        refused
          ? 'We can’t pay to this account. Add another.'
          : 'You can withdraw once it’s confirmed.'
      }
      onChange={
        !steps || two!.state !== 'later' || linked ? onChange : undefined
      }
    />
  );
  if (payment.load.kind === 'failed')
    return (
      <>
        {bank}
        <Section foot="Your payment account didn’t load.">
          <ListRow
            title="Try again"
            ink="link"
            onPress={() => void payment.refresh()}
          />
        </Section>
      </>
    );
  if (!account || !steps) return bank;
  return (
    <>
      <SetUp step={one!} payment={payment} account={account} />
      {bank}
      <WhoYouAre step={three!} payment={payment} account={account} />
    </>
  );
}

const STATE_WORDS: Record<DirectStep['state'], string> = {
  done: 'Done',
  todo: 'To do',
  waiting: 'Waiting',
  checking: 'Checking…',
  failed: 'Couldn’t check',
  later: '',
};
/** What the list under it is one of three of. */
function StepRow({ step }: { step: DirectStep }) {
  const t = useTheme();
  const state =
    step.state === 'later'
      ? `After step ${step.after}`
      : STATE_WORDS[step.state];
  return (
    <ListRow
      title={step.title}
      small={state}
      label={`Step ${step.n}: ${step.title}. ${state}`}
      before={
        step.state === 'done' ? (
          <Icon name="done" color={t.good} size={26} />
        ) : (
          <View style={[styles.n, { backgroundColor: t.tile }]}>
            <Txt
              kind="small"
              weight={600}
              color={t.cardInk}
              maxFontSizeMultiplier={1.3}
            >
              {step.n}
            </Txt>
          </View>
        )
      }
    />
  );
}

/** Step 1: the country, the kind of account, and the partner's page. */
function SetUp({
  step,
  payment,
  account,
}: {
  step: DirectStep;
  payment: PaymentAccount;
  account: BachsPaymentAccountStatus;
}) {
  const { country, entityType } = payment;
  const { status } = account;
  const copy = paymentAccountCopy(account.environment);
  if (status !== null && status !== 'FAILED')
    return (
      <Section
        foot={
          status === 'CREATING' || status === 'UNKNOWN'
            ? 'We couldn’t confirm your payment account yet. TipMe support will check it. Please don’t start again.'
            : copy.testLine || undefined
        }
      >
        <StepRow step={step} />
      </Section>
    );
  return (
    <Section
      foot={
        payment.error ||
        [
          copy.intro,
          country !== 'NG' &&
            'TipMe pays out in naira to Nigerian bank accounts for now.',
        ]
          .filter(Boolean)
          .join(' ')
      }
      bad={payment.error !== ''}
    >
      <StepRow step={step} />
      <PullRow
        title="Country"
        options={PAYMENT_COUNTRIES.map(({ code, name }) => ({
          label: name,
          on: code === country,
          onPress: () => payment.setCountry(code),
        }))}
      />
      <PullRow
        title="Account type"
        options={(['individual', 'company'] as const).map((type) => ({
          label: type === 'company' ? 'Company' : 'Individual',
          on: type === entityType,
          onPress: () => payment.setEntityType(type),
        }))}
      />
      <Go payment={payment} label={copy.setUp} />
    </Section>
  );
}

/** Step 3: what is still needed, and the partner's page again. */
function WhoYouAre({
  step,
  payment,
  account,
}: {
  step: DirectStep;
  payment: PaymentAccount;
  account: BachsPaymentAccountStatus;
}) {
  const copy = paymentAccountCopy(account.environment);
  const { status, requirementsDue } = account;
  const ready = status === 'ACTIVE' && account.chargesEnabled;
  const goes =
    !ready &&
    (status === 'ONBOARDING' || status === 'RESTRICTED' || status === 'ACTIVE');
  const foot: ReactNode = ready
    ? copy.ready
    : !goes
      ? undefined
      : payment.error ||
        [
          step.state === 'waiting'
            ? 'This page updates when it’s done.'
            : copy.confirmIntro,
          onboardingRequirements(requirementsDue).length > 0 &&
            `Still needed: ${requirementWords(requirementsDue).join(', ')}.`,
        ]
          .filter(Boolean)
          .join(' ');
  return (
    <Section foot={foot} bad={goes && payment.error !== ''}>
      {[
        <StepRow key="step" step={step} />,
        goes && <Go key="go" payment={payment} label="Continue setup" />,
      ]}
    </Section>
  );
}

const Go = ({ payment, label }: { payment: PaymentAccount; label: string }) => (
  <ListRow
    title={label}
    ink="link"
    busy={payment.busy}
    end={payment.busy && <ActivityIndicator />}
    onPress={() =>
      void payment.start(PRESSED as Parameters<PaymentAccount['start']>[0])
    }
  />
);

const styles = StyleSheet.create({
  n: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 26,
    height: 26,
    borderRadius: 13,
  },
});
