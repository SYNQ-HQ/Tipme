import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ActivityIndicator, View } from 'react-native';
import type {
  CollectStatusView,
  OwnPayoutDestinationState,
} from '@tipme/contracts';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import type { Panel } from '@/components/dashboard/use-panel';
import { bankFormMessage } from '@/lib/bank-form-words';
import { whenAt } from '@/lib/redesign-withdraw';
import { usePayoutBanks } from '@/lib/use-payout-banks';
import { CodeBoxes } from '~/account/code-boxes';
import { UnderCode } from '~/account/pieces';
import type { FlowPage } from '~/shell/flow';
import { useComeBack } from '~/ui/bar';
import { Icon } from '~/ui/icon';
import {
  ListField,
  ListRow,
  Section,
  ValueRow,
  type InputHandle,
} from '~/ui/list';
import { LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { BankList } from './bank-list';
import { Lead } from './page';
import { useReadOut } from './parts';
import {
  CHECKS_USED,
  digitsOf,
  useCollectBank,
  useDirectBank,
} from './use-bank-steps';

type At = 'account' | 'banks' | 'number';
/** Which bank is settled, or null: none, one still being checked, or one to be added again. */
const settledBank = (collect: CollectStatusView | null) =>
  collect?.bank?.state === 'verified' && !collect.readdBank
    ? `${collect.bank.bankName} ${collect.bank.last4}`
    : null;

/**
 * The bank account withdrawals go to, as pages of a flow: what it is, then the bank, the number and the name
 * the bank has for it, and the code from their email. The steps and refusals are use-bank-steps.ts's.
 */
export function useBankPages({
  collect,
  reload,
  own,
  wanted,
  onSaved,
  path = '/v1/me/payout-destination',
  nameFromBank = false,
  about,
}: {
  /** Null for someone whose tips go straight to their own account with the partner. */
  collect: CollectStatusView | null;
  reload: () => Promise<unknown>;
  own: Pick<Panel<OwnPayoutDestinationState>, 'data' | 'error' | 'reload'>;
  /** The next thing to do is to choose a bank: the list is read before it is asked for. */
  wanted: boolean;
  onSaved: () => void;
  /** Whose bank it is: a business's has its own address. */
  path?: string;
  /** Only the name the bank gives will do: it can't be typed. */
  nameFromBank?: boolean;
  /** Under the account there is: what it waits for, or why it can't be used. */
  about?: ReactNode;
}) {
  const [trail, setTrail] = useState<readonly At[]>([]);
  const [words, setWords] = useState('');
  const { state: list, retry } = usePayoutBanks(wanted || trail.length > 0);
  // The bank there was when this opened: a new one starts empty while it is still the one.
  const [before, setBefore] = useState<string | null>(null);
  const settled = settledBank(collect);
  const changing = settled !== null && settled === before;
  const added = useCollectBank({
    bank: changing || collect?.readdBank ? null : (collect?.bank ?? null),
    read: collect,
    onAdded: (state) => {
      void reload();
      // No state: nobody has answered, so nothing says it is saved and the page keeps its words.
      if (state !== null) done();
    },
    onNewCode: () => undefined,
  });
  const direct = useDirectBank({
    path,
    nameFromBank,
    onSaved: () => done(),
    onHeld: () => void own.reload(),
    onNewCode: () => undefined,
  });
  const close = () => {
    setTrail([]);
    added.toDetails();
    direct.toDetails();
  };
  const done = () => {
    buzz.done();
    close();
    onSaved();
  };
  // Settled by a read: a first one whose answer was lost had arrived, or a change had.
  const arrived = useEffectEvent(() => {
    if (trail.length > 0) done();
  });
  const now = collect !== null && settled !== null && !changing;
  useEffect(() => {
    if (now) arrived();
  }, [now]);

  const { kind } = added.step;
  // Asking for another code is still the code's page.
  const [coding, setCoding] = useState(false);
  if (coding ? kind === 'details' || kind === 'confirm' : kind === 'code')
    setCoding(!coding);
  const code = collect ? coding : direct.step === 'code';
  const busy = collect
    ? kind === 'looking' || kind === 'sending' || kind === 'adding'
    : direct.busy;
  const first = !(collect ? settled : own.data?.destination);
  const chosen = collect ? added.bankCode : direct.bankCode;
  const bankName = list.banks?.find((one) => one.code === chosen)?.name ?? '';

  const back = () => {
    if (!code) return setTrail(trail.slice(0, -1));
    if (collect) added.toDetails();
    else direct.toDetails();
  };
  const page: Record<At, () => FlowPage> = {
    account: () => ({
      key: 'bank',
      title: 'Bank account',
      small: true,
      body: (
        <AccountPage
          collect={collect}
          own={own}
          onChange={() => setTrail([...trail, 'banks'])}
        >
          {about}
        </AccountPage>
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
          value={chosen}
          onPick={(bank) => {
            if (collect) {
              added.setBankCode(bank.code);
              added.toDetails();
            } else direct.setBankCode(bank.code);
            setTrail([...trail, 'number']);
          }}
        />
      ),
    }),
    number: () => ({
      key: 'number',
      title: 'Account number',
      small: true,
      held: busy && !code,
      body: collect ? (
        <CollectNumber given={added} bankName={bankName} />
      ) : (
        <DirectNumber given={direct} bankName={bankName} />
      ),
    }),
  };
  const pages = trail.map((at) => page[at]());
  if (code) {
    const problem = collect ? (added.wrong.code ?? '') : direct.error;
    const typed = collect ? added.code : direct.code;
    pages.push({
      key: 'bank-code',
      title: 'Check your email',
      small: true,
      held: busy,
      body: (
        <Screen>
          <Lead>
            {first
              ? 'Enter the code to add your bank.'
              : 'Enter the code to change your bank.'}
          </Lead>
          <CodeBoxes
            value={typed}
            busy={busy}
            onChange={(digits) => {
              if (collect) added.setCode(digits);
              else direct.setCode(digits);
              if (digits.length < 6) return;
              if (!collect) void direct.save(digits);
              else if (added.step.kind === 'code')
                void added.add(added.step.bankName, digits);
            }}
          />
          <UnderCode
            problem={problem}
            busy={busy}
            onAgain={() => {
              if (!collect) void direct.sendCode();
              else if (added.step.kind === 'code')
                void added.sendCode(added.step.bankName);
            }}
          />
        </Screen>
      ),
    });
  }
  return {
    pages,
    busy,
    back,
    /** What the partner says of the bank that was added: still being checked, by hand or not. */
    state: collect ? added.state : null,
    /** `account`: what there is now, first. */
    open: (at: 'account' | 'banks') => {
      setBefore(settled);
      setWords('');
      for (const one of [added, direct]) {
        one.toDetails();
        one.setBankCode('');
        one.setAccountNumber('');
      }
      setTrail([at]);
    },
  };
}

/** The account there is, and changing it. */
export function AccountPage({
  collect,
  own,
  onChange,
  children,
}: {
  collect: CollectStatusView | null;
  own: Pick<Panel<OwnPayoutDestinationState>, 'data' | 'error' | 'reload'>;
  onChange: () => void;
  children?: ReactNode;
}) {
  if (!own.data)
    return (
      <Screen>
        {own.error ? (
          <LoadFailed onRetry={own.reload} />
        ) : (
          <Section>
            <RowBones rows={3} label="Loading your bank account" />
          </Section>
        )}
      </Screen>
    );
  const { bankChangesFrom } = own.data;
  const { destination } = own.data;
  const bank = collect ? collect.bank : destination;
  const refused = !collect && destination?.status === 'rejected';
  return (
    <Screen reads={[own]}>
      {bank && (
        <Section
          foot={
            refused ? 'We can’t pay to this account. Add another.' : undefined
          }
          bad
        >
          <ValueRow label="Bank">{bank.bankName}</ValueRow>
          <ValueRow label="Account">{`••${bank.last4}`}</ValueRow>
          {bank.accountName && (
            <ValueRow label="Name">{bank.accountName}</ValueRow>
          )}
        </Section>
      )}
      {children}
      {bankChangesFrom ? (
        <BankHeld until={bankChangesFrom} />
      ) : (
        <Section>
          <ListRow
            title={
              bank && !refused ? 'Change bank account' : 'Add bank account'
            }
            ink="link"
            onPress={onChange}
          />
        </Section>
      )}
    </Screen>
  );
}

/** After the sign-in email changed, the bank stays as it is for a while. */
export const BankHeld = ({ until }: { until: string }) => (
  <Notice
    quiet
    icon="clock"
    title={`You can change it from ${whenAt(until).replaceAll(' ', '\u00a0')}`}
    body="You changed your sign-in email recently."
  />
);

export const NUMBER = {
  label: 'Account number',
  digits: true,
  keyboardType: 'number-pad',
  inputMode: 'numeric',
  autoComplete: 'off',
  placeholder: '10 digits',
} as const;

function NameRow({ name }: { name: string }) {
  const t = useTheme();
  useReadOut(`Name on the account: ${name}`);
  return (
    <Section>
      <ListRow
        title={name}
        small="Name on the account"
        before={<Icon name="done" color={t.good} size={22} />}
      />
    </Section>
  );
}

/** The number, and the name its bank has for it, looked up as soon as all ten digits are there. */
export function NumberPage({
  bankName,
  value,
  onType,
  busy,
  wrong,
  hint,
  check,
  ready,
  onAgain,
  onContinue,
  children,
}: {
  bankName: string;
  value: string;
  onType: (digits: string) => void;
  busy: boolean;
  /** What is wrong, or ''. */
  wrong: string;
  /** Said in its place while nothing is. */
  hint?: string;
  check: { kind: string; accountName?: string };
  /** There is a name to go on with. */
  ready: boolean;
  /** The bank couldn't be asked, and may be again. */
  onAgain?: () => void;
  onContinue: () => void;
  children?: ReactNode;
}) {
  const t = useTheme();
  const field = useRef<InputHandle>(null);
  useComeBack(() => field.current?.focus());
  return (
    <Screen
      foot={
        onAgain ? (
          <Button full kind="purple" label="Check again" onPress={onAgain} />
        ) : (
          <Button
            full
            kind="purple"
            label="Continue"
            busy={busy}
            disabled={!ready}
            onPress={onContinue}
          />
        )
      }
    >
      <Section foot={wrong || hint} bad={wrong !== ''}>
        <ValueRow label="Bank">{bankName}</ValueRow>
        <ListField
          {...NUMBER}
          ref={field}
          autoFocus
          value={value}
          editable={!busy}
          onChangeText={(text) => onType(digitsOf(text).slice(0, 10))}
        />
      </Section>
      {check.kind === 'checking' && (
        <Section>
          <ListRow
            title="Checking the name at your bank…"
            ink="quiet"
            before={<ActivityIndicator color={t.cardQuiet} />}
          />
        </Section>
      )}
      {check.kind === 'found' && check.accountName && (
        <NameRow name={check.accountName} />
      )}
      {children}
    </Screen>
  );
}

function DirectNumber({
  given,
  bankName,
}: {
  given: ReturnType<typeof useDirectBank>;
  bankName: string;
}) {
  const { check, busy, typing } = given;
  const wrong =
    given.error && given.step === 'details'
      ? given.error
      : check.kind === 'failed'
        ? check.code === 'RATE_LIMITED'
          ? CHECKS_USED
          : bankFormMessage(check.code)
        : check.kind === 'not_found' && !typing
          ? bankFormMessage('BANK_NAME_UNKNOWN')
          : '';
  return (
    <NumberPage
      bankName={bankName}
      value={given.accountNumber}
      onType={given.setAccountNumber}
      busy={busy}
      wrong={wrong}
      check={check}
      ready={Boolean(given.accountName)}
      onAgain={
        check.kind === 'failed' && check.code !== 'RATE_LIMITED'
          ? given.checkAgain
          : undefined
      }
      onContinue={() => void given.sendCode()}
    >
      {typing && (
        <Section foot="We couldn’t find this name at the bank. Enter it as your bank shows it.">
          <ListField
            label="Name on the account"
            autoCapitalize="words"
            autoCorrect={false}
            maxLength={100}
            value={given.typedName}
            editable={!busy}
            onChangeText={given.setTypedName}
          />
        </Section>
      )}
    </NumberPage>
  );
}

/** Their name as their bank has it, the number, and "This is me" to the name the bank gives. */
function CollectNumber({
  given,
  bankName,
}: {
  given: ReturnType<typeof useCollectBank>;
  bankName: string;
}) {
  const { step, wrong, error } = given;
  const found =
    step.kind === 'confirm' || step.kind === 'sending' || step.kind === 'code'
      ? step.bankName
      : null;
  const looking = step.kind === 'looking';
  const asking = step.kind === 'sending';
  const busy = looking || asking;
  const field = useRef<InputHandle>(null);
  useComeBack(() => field.current?.focus());
  // What was found was for what was typed then.
  const change = (set: (text: string) => void) => (text: string) => {
    if (found) given.toDetails();
    set(text);
  };
  const name = { autoCapitalize: 'words', autoCorrect: false } as const;
  return (
    <Screen
      foot={
        <Button
          full
          kind="purple"
          label={found ? 'This is me' : 'Continue'}
          busy={busy}
          onPress={() => void (found ? given.sendCode(found) : given.lookUp())}
        />
      }
    >
      <Section
        foot={wrong.first ?? wrong.last ?? COLLECT_COPY.nameHint}
        bad={Boolean(wrong.first ?? wrong.last)}
      >
        <ListField
          {...name}
          label="First name"
          wrong={Boolean(wrong.first)}
          autoComplete="given-name"
          textContentType="givenName"
          autoFocus
          maxLength={60}
          value={given.first}
          editable={!busy}
          onChangeText={change(given.setFirst)}
        />
        <ListField
          {...name}
          label="Last name"
          wrong={Boolean(wrong.last)}
          autoComplete="family-name"
          textContentType="familyName"
          maxLength={60}
          value={given.last}
          editable={!busy}
          onChangeText={change(given.setLast)}
        />
      </Section>
      <Section foot={wrong.bank ?? wrong.number ?? (error || undefined)} bad>
        <ValueRow label="Bank">{bankName}</ValueRow>
        <ListField
          {...NUMBER}
          ref={field}
          value={given.accountNumber}
          editable={!busy}
          onChangeText={(text) =>
            change(given.setAccountNumber)(digitsOf(text).slice(0, 10))
          }
        />
      </Section>
      {found && (
        <View>
          <NameRow name={found} />
        </View>
      )}
    </Screen>
  );
}
