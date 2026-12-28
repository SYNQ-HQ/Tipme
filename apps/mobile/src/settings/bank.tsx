import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  PAYMENT_COUNTRIES,
  type BachsPaymentAccountStatus,
  type CollectStatusView,
  type OwnPayoutDestinationState,
} from '@tipme/contracts';
import { COLLECT_NAME_RECHECK_NOTICE } from '@tipme/contracts/copy';
import {
  usePaymentAccount,
  type PaymentAccount,
} from '@/app/dashboard/settings/payment-account-card';
import { useCollectStatus } from '@/components/dashboard/collect-status';
import { usePanel } from '@/components/dashboard/use-panel';
import { holderName } from '@/lib/bank-holder-name';
import {
  currentStep,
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
import { Icon } from '~/ui/icon';
import { Bones, Panel, Slip, Tag } from '~/ui/parts';
import { Button } from '~/ui/press';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { BankForm } from '~/withdraw/bank-form';
import { Acts, Pick, SetRow, Soft } from './parts';

/**
 * Where withdrawals go. The forms are Withdraw's own (withdraw/bank-form.tsx), so the name check, the
 * codes and the waits are one thing. `linked`: a link came here for the bank itself, so its step is open
 * even before the payment account.
 */
export function SettingsBank({ linked }: { linked: boolean }) {
  const { collect, known, failed, reload } = useCollectStatus();
  return (
    <Panel title="Your bank account" testID="bank-part">
      {failed ? (
        <>
          <Soft>
            We couldn’t load it. Your money is safe. Check your connection and
            try again.
          </Soft>
          <Acts>
            <Button label="Try again" full onPress={() => void reload()} />
          </Acts>
        </>
      ) : !known ? (
        <Bones
          on="sheet"
          heights={[72, 56]}
          label="Loading your bank account"
        />
      ) : collect ? (
        <Collected collect={collect} reload={reload} />
      ) : (
        <Direct linked={linked} />
      )}
    </Panel>
  );
}

/** The saved bank: its name and last four digits, whose it is, and a word on its state. */
function Saved({
  bankName,
  last4,
  accountName,
  status,
  waiting = false,
}: {
  bankName: string;
  last4: string;
  accountName: string | null | undefined;
  status: string;
  waiting?: boolean;
}) {
  const t = useTheme();
  const holder = holderName(accountName);
  return (
    <View style={[styles.bank, { backgroundColor: t.sheetTile }]}>
      <View style={styles.face} accessibilityElementsHidden>
        <Icon name="bank" color={BRAND.white} size={20} />
      </View>
      <View style={styles.words}>
        <Txt kind="strong" color={t.sheetInk}>{`${bankName} ••${last4}`}</Txt>
        {holder && (
          <Txt kind="tiny" color={t.sheetQuiet}>
            {holder}
          </Txt>
        )}
        {status !== '' && (
          <View style={styles.tag}>
            <Tag tone={waiting ? 'wait' : 'good'} on="sheet">
              {status}
            </Tag>
          </View>
        )}
      </View>
    </View>
  );
}

function Changing({
  onSaved,
  onDone,
}: {
  onSaved: () => void;
  onDone: () => void;
}) {
  return (
    <BankForm
      onSaved={() => {
        onDone();
        onSaved();
        say('Bank account saved');
      }}
      onCancel={onDone}
    />
  );
}

/** A person TipMe collects for: their verified bank, or the way to add one. */
function Collected({
  collect,
  reload,
}: {
  collect: CollectStatusView;
  reload: () => Promise<void>;
}) {
  const [changing, setChanging] = useState(false);
  const { bank } = collect;
  // After support changed their name, the bank is added again.
  const settled =
    collect.verified && !collect.readdBank && bank?.state === 'verified'
      ? bank
      : null;
  // Adding a bank account has one place, Withdraw (owner, 17 Dec 2026). One being checked is still here.
  const noBank = !settled && (bank === null || collect.readdBank);
  return (
    <>
      <Soft>The bank account your withdrawals go to.</Soft>
      {settled && !changing && (
        <>
          <Saved
            {...settled}
            // Only once TipMe's own bank-name check has passed (owner, 13 Dec).
            status={settled.nameCheckPassed ? 'Verified' : ''}
          />
          <Change onPress={() => setChanging(true)} />
        </>
      )}
      {settled && changing && (
        <Changing
          onSaved={() => void reload()}
          onDone={() => setChanging(false)}
        />
      )}
      {!settled && collect.readdBank && (
        <Soft>{COLLECT_NAME_RECHECK_NOTICE.formLine}</Soft>
      )}
      {noBank && (
        <Acts>
          <Button label="Add bank account" full href="/dashboard/withdraw" />
        </Acts>
      )}
      {!settled && !noBank && (
        <BankForm onSaved={() => void reload()} onCancel={() => undefined} />
      )}
    </>
  );
}
const Change = ({ onPress }: { onPress: () => void }) => (
  <Acts>
    <Button label="Change bank account" kind="quiet" full onPress={onPress} />
  </Acts>
);

const STATUS = {
  usable: 'Usable',
  pending_review: 'Being checked',
  rejected: 'Rejected',
} as const;

/** The bank of a person whose tips are paid into their own payment account. */
function DirectBank({ onBank }: { onBank: (bank: DirectBankState) => void }) {
  const own = usePanel<OwnPayoutDestinationState>('/v1/me/payout-destination', {
    resync: false,
  });
  const [changing, setChanging] = useState(false);
  const { data } = own;
  const state: DirectBankState = data
    ? (data.destination?.status ?? 'none')
    : own.error
      ? 'failed'
      : null;
  useEffect(() => onBank(state), [state, onBank]);
  if (!data)
    return own.error ? (
      <>
        <Slip title="Couldn’t load your bank account">Please try again.</Slip>
        <Acts>
          <Button
            label="Try again"
            kind="quiet"
            full
            onPress={() => void own.reload()}
          />
        </Acts>
      </>
    ) : (
      <Bones on="sheet" heights={[72, 56]} label="Loading your bank account" />
    );
  const { destination, bankChangesFrom } = data;
  // While changes are paused, the form says so and until when.
  const form =
    Boolean(bankChangesFrom) ||
    changing ||
    !destination ||
    destination.status === 'rejected';
  return (
    <>
      <Soft>The bank account your withdrawals go to.</Soft>
      {destination && (
        <Saved
          {...destination}
          status={STATUS[destination.status]}
          waiting={destination.status !== 'usable'}
        />
      )}
      {destination?.status === 'pending_review' && (
        <Soft>You can withdraw once it’s confirmed. We’ll keep checking.</Soft>
      )}
      {form ? (
        <Changing
          onSaved={() => void own.reload()}
          onDone={() => setChanging(false)}
        />
      ) : (
        <Change onPress={() => setChanging(true)} />
      )}
    </>
  );
}

/**
 * Our payment partner's page opens over the app. On coming back everything is read again the way the
 * website does on its return: the server asks the partner, and the address proves nothing.
 */
function Direct({ linked }: { linked: boolean }) {
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    const back = () => {
      location.search = '?payment-account=return';
      setVisit((n) => n + 1);
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);
  // The steps' own effect has read it by now: a child's effects run first.
  useEffect(() => {
    location.search = '';
  }, [visit]);
  return <DirectSteps key={visit} linked={linked} />;
}

/** Before the account is read: nothing about it is said yet. */
const UNREAD = {
  status: null,
  chargesEnabled: false,
  requirementsDue: [] as string[],
};

/**
 * Getting paid in three steps: the payment account, the bank, and who you are. Only the current one's
 * action is out. With no payment account to set up there is only the bank.
 */
function DirectSteps({ linked }: { linked: boolean }) {
  const payment = usePaymentAccount();
  const [bank, setBank] = useState<DirectBankState>(null);
  const account = payment.load.kind === 'ready' ? payment.load.account : null;
  const plain = !account?.enabled;
  const steps = directGetPaidSteps({ account: account ?? UNREAD, bank });
  const current = currentStep(steps);
  return (
    <View>
      {steps.map((step) => {
        const shown =
          plain ||
          step.state !== 'later' ||
          step.keepOpen ||
          (step.n === 2 && linked);
        return (
          <View key={step.n}>
            {!plain && <StepHead step={step} />}
            {/* Kept while it waits, only out of sight: the bank is read once, and says its own state. */}
            <View style={shown ? null : styles.gone}>
              {step.n === 2 ? (
                <DirectBank onBank={setBank} />
              ) : !account ? (
                step.n === 1 && <Unread payment={payment} />
              ) : plain ? null : step.n === 1 ? (
                <SetUp payment={payment} account={account} />
              ) : (
                <WhoYouAre
                  payment={payment}
                  account={account}
                  waiting={step.state === 'waiting'}
                  primary={current?.n === 3}
                />
              )}
            </View>
          </View>
        );
      })}
    </View>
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
function StepHead({ step }: { step: DirectStep }) {
  const t = useTheme();
  const done = step.state === 'done';
  const state =
    step.state === 'later'
      ? `After step ${step.after}`
      : STATE_WORDS[step.state];
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={`Step ${step.n}: ${step.title}. ${state}`}
      style={[
        styles.head,
        step.n > 1 && { borderTopWidth: 1, borderTopColor: t.sheetLine },
      ]}
    >
      <View
        style={[
          styles.n,
          { backgroundColor: done ? BRAND.purple : t.sheetTile },
        ]}
      >
        {done ? (
          <Icon name="check" color={BRAND.white} size={14} width={3} />
        ) : (
          <Txt kind="small" weight={700} color={t.sheetInk}>
            {step.n}
          </Txt>
        )}
      </View>
      <View style={styles.words}>
        <Txt kind="strong" color={t.sheetInk}>
          {step.title}
        </Txt>
        <Txt kind="tiny" color={t.sheetQuiet}>
          {state}
        </Txt>
      </View>
    </View>
  );
}

/** Before the payment account is read, or when the read failed. */
function Unread({ payment }: { payment: PaymentAccount }) {
  const { heading } = paymentAccountCopy(null);
  return (
    <View style={styles.unread}>
      {payment.load.kind === 'loading' ? (
        <Soft>Checking your payment account…</Soft>
      ) : (
        <>
          <Slip title="Couldn’t load your payment account">
            Please try again.
          </Slip>
          <Acts>
            <Button
              label="Try again"
              hint={heading}
              kind="quiet"
              full
              onPress={() => void payment.refresh()}
            />
          </Acts>
        </>
      )}
    </View>
  );
}
const NotSetUp = ({ children }: { children: string }) =>
  children ? <Slip title="Not set up">{children}</Slip> : null;

/** Step 1: the country, the kind of account, and the partner's page. */
function SetUp({
  payment,
  account,
}: {
  payment: PaymentAccount;
  account: BachsPaymentAccountStatus;
}) {
  const { country, entityType } = payment;
  const [choosing, setChoosing] = useState(false);
  const { status } = account;
  const copy = paymentAccountCopy(account.environment);
  if (status === 'CREATING' || status === 'UNKNOWN')
    return (
      <Slip title="We’re checking your account">
        We couldn’t confirm your payment account yet. TipMe support will check
        it; please don’t start again.
      </Slip>
    );
  if (status !== null && status !== 'FAILED')
    return (
      <>
        {copy.testLine !== '' && <Soft>{copy.testLine}</Soft>}
        <Soft>Your payment account is set up.</Soft>
      </>
    );
  return (
    <>
      <Soft>{copy.intro}</Soft>
      <Soft>Tips can’t be paid until you set up your payment account.</Soft>
      <NotSetUp>{payment.error}</NotSetUp>
      <SetRow
        first
        title="Country"
        now={PAYMENT_COUNTRIES.find(({ code }) => code === country)?.name}
        onPress={() => setChoosing(!choosing)}
      />
      {choosing && (
        <Pick
          label="Choose your country"
          options={PAYMENT_COUNTRIES.map(({ code, name }) => ({
            id: code,
            label: name,
            name,
          }))}
          value={country}
          onChange={(code) => {
            payment.setCountry(code);
            setChoosing(false);
          }}
        />
      )}
      {country !== 'NG' && (
        <Soft>TipMe pays out in naira to Nigerian bank accounts for now.</Soft>
      )}
      <Pick
        label="Account type"
        options={[
          { id: 'individual', label: 'Individual', name: 'Individual' },
          { id: 'company', label: 'Company', name: 'Company' },
        ]}
        value={entityType}
        onChange={payment.setEntityType}
      />
      <Go payment={payment} label={copy.setUp} />
    </>
  );
}

/** Step 3: what is still needed, and the partner's page again. */
function WhoYouAre({
  payment,
  account,
  waiting,
  primary,
}: {
  payment: PaymentAccount;
  account: BachsPaymentAccountStatus;
  waiting: boolean;
  primary: boolean;
}) {
  const copy = paymentAccountCopy(account.environment);
  const { status, requirementsDue } = account;
  if (status === 'ACTIVE' && account.chargesEnabled)
    return <Soft>{copy.ready}</Soft>;
  return (
    <>
      <Soft>
        {waiting ? 'This page updates when it’s done.' : copy.confirmIntro}
      </Soft>
      {onboardingRequirements(requirementsDue).length > 0 && (
        <Soft>{`Still needed: ${requirementWords(requirementsDue).join(', ')}`}</Soft>
      )}
      <NotSetUp>{payment.error}</NotSetUp>
      {(status === 'ONBOARDING' ||
        status === 'RESTRICTED' ||
        status === 'ACTIVE') && (
        <Go
          payment={payment}
          label="Continue setup"
          kind={primary ? 'black' : 'quiet'}
        />
      )}
    </>
  );
}
function Go({
  payment,
  label,
  kind = 'black',
}: {
  payment: PaymentAccount;
  label: string;
  kind?: 'black' | 'quiet';
}): ReactNode {
  return (
    <Acts>
      <Button
        label={payment.busy ? 'Opening…' : label}
        kind={kind}
        full
        busy={payment.busy}
        onPress={() =>
          void payment.start(PRESSED as Parameters<PaymentAccount['start']>[0])
        }
      />
    </Acts>
  );
}

const styles = StyleSheet.create({
  bank: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
    padding: 14,
    borderRadius: RADIUS.slip,
    borderCurve: 'continuous',
  },
  face: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 44,
    height: 44,
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: BRAND.purple,
  },
  words: { flex: 1, minWidth: 0 },
  tag: { flexDirection: 'row', marginTop: 4 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
    paddingTop: 14,
  },
  n: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  unread: { marginBottom: 14 },
  gone: { display: 'none' },
});
