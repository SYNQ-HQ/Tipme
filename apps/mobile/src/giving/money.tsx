import { useEffect, useRef, useState, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import type { OrganisationWithdrawalRow } from '@tipme/contracts';
import {
  useGivingSettlement,
  useGivingWithdrawals,
} from '@/app/dashboard/giving/settlement/use-giving-settlement';
import { useOnline } from '@/components/use-online';
import type { BankHandle } from '@/lib/giving/giving-settlement-api';
import type { BankCardState } from '@/lib/giving/settlement-bank';
import {
  bankNote,
  hasArrived,
  sinceStart,
  wentWords,
  type KeptRequest,
} from '@/lib/redesign-giving-money';
import { whenAt } from '@/lib/redesign-withdraw';
import { bankLabel } from '@/lib/withdrawal-bank';
import { Heart } from '~/ui/heart';
import { Money } from '~/ui/money';
import {
  Bones,
  Card,
  LoadFailed,
  Pair,
  Panel,
  Problem,
  Row,
  Tag,
} from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { GivingBankSheet, useGivingBank } from './bank';
import type { Opened } from './page';
import { Acts, Big, SheetActs, Soft } from './parts';
import { GivingWithdraw } from './withdraw';

/** A withdrawal with no answer yet, and the ones the list had before it. */
export type Asking = {
  kept: KeptRequest | null;
  known: ReadonlySet<string> | null;
};

/** What is ready, the bank, each withdrawal and how it all adds up. */
export function GivingMoney({
  organisation,
  page,
  toBank,
}: Opened & {
  /** The address asks for the bank: its form opens when there is none yet. */
  toBank: boolean;
}) {
  const t = useTheme();
  if (organisation.status === 'pending')
    return (
      <Screen title="Money" testID="giving-money">
        <Card style={styles.none}>
          <Heart mood="wonder" />
          <Txt kind="lead" color={t.cardInk} center>
            Add your bank after TipMe verifies you
          </Txt>
          <Txt color={t.cardQuiet} center>
            The name on it must match your registered name.
          </Txt>
        </Card>
      </Screen>
    );
  return (
    <Settled organisation={organisation} bank={page.bank} toBank={toBank} />
  );
}

function Settled({
  organisation,
  bank,
  toBank,
}: Pick<Opened, 'organisation'> & { bank: BankHandle; toBank: boolean }) {
  const online = useOnline();
  const {
    data,
    error,
    reload,
    updatedAt,
    mayWithdraw,
    mayWithdrawKnown,
    sheet,
    setSheet,
    asked,
    onAsked,
  } = useGivingSettlement(organisation);
  const ours = useGivingBank(organisation, bank, toBank);
  // Whenever the totals are read again the bank is too: it says whether withdrawing waits, and
  // reading it moves an unfinished one on.
  const at = updatedAt?.getTime() ?? 0;
  const { reload: readBank } = bank;
  const last = useRef(0);
  useEffect(() => {
    if (last.current && at !== last.current) void readBank();
    last.current = at;
  }, [at, readBank]);
  const askingRef = useRef<Asking>({ kept: null, known: null });
  return (
    <Screen title="Money" testID="giving-money" reads={[{ reload }]}>
      {!data ? (
        error ? (
          <LoadFailed onRetry={reload} />
        ) : (
          <Card>
            <Bones heights={[28, 54, 52, 52]} label="Loading your money" />
          </Card>
        )
      ) : data.scope === 'branch' ? (
        <Branch given={data.givenMinor} fees={data.giftFeesMinor} />
      ) : (
        <Whole
          {...data}
          status={organisation.status}
          role={organisation.role}
          ours={ours}
          bank={bank}
          at={at}
          online={online}
          mayWithdraw={mayWithdraw}
          mayWithdrawKnown={mayWithdrawKnown}
          onWithdraw={() => setSheet(true)}
          withdrawals={
            <Withdrawals
              // Asked for a new one: read from the top again.
              key={asked}
              organisationId={organisation.id}
              at={at}
              askingRef={askingRef}
            />
          }
        />
      )}
      <GivingWithdraw
        open={sheet}
        organisationId={organisation.id}
        online={online}
        askingRef={askingRef}
        onClose={() => setSheet(false)}
        onSee={() => {
          setSheet(false);
          onAsked();
        }}
        onAsked={onAsked}
      />
      <GivingBankSheet ours={ours} online={online} />
    </Screen>
  );
}

function Branch({ given, fees }: { given: string; fees: string }) {
  const t = useTheme();
  return (
    <>
      <Card>
        <Txt kind="small" color={t.cardQuiet}>
          Given at your branch since the start
        </Txt>
        <Big>
          <Money minor={given} />
        </Big>
        <Line title="TipMe’s fees" minor={fees} />
      </Card>
      <Txt kind="small" color={t.ink}>
        Withdrawals are for the owner, HQ admins and Finance.
      </Txt>
    </>
  );
}

type Ours = ReturnType<typeof useGivingBank>;
type WholeMoney = Extract<
  NonNullable<ReturnType<typeof useGivingSettlement>['data']>,
  { scope: 'organisation' }
>;

function Whole({
  totals,
  differences,
  status,
  role,
  ours,
  bank,
  at,
  online,
  mayWithdraw,
  mayWithdrawKnown,
  onWithdraw,
  withdrawals,
}: WholeMoney &
  Pick<Opened['organisation'], 'status' | 'role'> & {
    ours: Ours;
    bank: BankHandle;
    at: number;
    online: boolean;
    mayWithdraw: boolean;
    mayWithdrawKnown: boolean;
    onWithdraw: () => void;
    withdrawals: React.ReactNode;
  }) {
  const t = useTheme();
  const { pending } = totals;
  const nothing = totals.givenMinor === '0';
  const paused = status === 'suspended';
  const { read, state } = ours.form;
  const missing = !paused && read.kind === 'ready' && state.kind === 'none';
  const note = bankNote(state, Math.max(ours.now, at));
  // While one account is set up another may be ready: the quote decides.
  const waits = note !== null && state.kind !== 'settingUp';
  const why = nothing
    ? 'Gifts show here once they’re ready.'
    : paused
      ? 'TipMe paused this organisation, so you can’t withdraw for now.'
      : !mayWithdraw && mayWithdrawKnown
        ? role === 'hq_admin'
          ? 'Only the owner can withdraw. They can let you do it too.'
          : 'Only the owner, and HQ admins they choose, can withdraw.'
        : null;
  return (
    <>
      {missing ? (
        <AddBank ours={ours} />
      ) : (
        note &&
        !paused && (
          <Panel title={note.title}>
            <Soft>{note.words}</Soft>
          </Panel>
        )
      )}
      {differences.length > 0 && (
        <Panel>
          <Txt color={t.sheetInk}>
            <Txt weight={700} color={t.sheetInk}>
              We’re checking a difference in our records.
            </Txt>{' '}
            We’ll tell you when it’s sorted. You don’t need to do anything.
          </Txt>
        </Panel>
      )}
      {!(missing && nothing) && (
        <Card testID="giving-ready">
          <Txt kind="small" color={t.cardQuiet}>
            Ready to withdraw
          </Txt>
          <Big>
            <Money minor={pending.inAccountMinor} />
          </Big>
          {why ? (
            <Txt kind="small" color={t.cardQuiet}>
              {why}
            </Txt>
          ) : (
            // The panel above says what it waits for.
            mayWithdraw &&
            !missing &&
            !waits && (
              <View style={styles.withdraw}>
                <Acts>
                  <Button
                    label="Withdraw"
                    kind="white"
                    disabled={!online}
                    onPress={onWithdraw}
                  />
                </Acts>
              </View>
            )
          )}
          {pending.inWithdrawalMinor !== '0' && (
            <Line
              title="On its way"
              small="To your bank"
              minor={pending.inWithdrawalMinor}
            />
          )}
          {pending.heldMinor !== '0' && (
            <Line
              title="Not ready yet"
              small="Your newest gifts. They move up on their own"
              minor={pending.heldMinor}
            />
          )}
        </Card>
      )}
      {!paused && !missing && <BankRow ours={ours} reload={bank.reload} />}
      {!nothing && (
        <>
          {withdrawals}
          <Card title="Since the start">
            {sinceStart(totals).map((line, i) => (
              <Line
                key={line.label}
                first={i === 0}
                title={line.label}
                minor={line.minor}
                less={line.less}
              />
            ))}
          </Card>
        </>
      )}
    </>
  );
}

/** One line of money: what it is, and how much. */
function Line({
  title,
  small,
  minor,
  less = false,
  first,
}: {
  title: string;
  small?: string;
  minor: string;
  /** Taken away from what was given. */
  less?: boolean;
  first?: boolean;
}) {
  const t = useTheme();
  return (
    <Row
      title={title}
      small={small}
      first={first}
      end={
        <Txt weight={700} color={t.cardInk}>
          {less && minor !== '0' && (
            <Txt weight={700} color={t.cardInk} accessibilityLabel="minus ">
              −
            </Txt>
          )}
          <Money minor={minor} />
        </Txt>
      }
    />
  );
}

/** No bank yet, or the last one had someone else's name on it. */
function AddBank({ ours }: { ours: Ours }) {
  const { refused, mayChange } = ours.form;
  return (
    <Panel
      title={
        refused ? 'That bank account wasn’t added' : 'Where should gifts go?'
      }
    >
      <Soft>
        {refused
          ? 'The name on it didn’t match your registered name. Try another account in your registered name.'
          : 'Add a bank account in your registered name. We check that they match.'}
      </Soft>
      {mayChange ? (
        <Acts>
          <Button label="Add bank account" kind="purple" onPress={ours.open} />
        </Acts>
      ) : (
        <Soft>Only the owner can add it.</Soft>
      )}
    </Panel>
  );
}

const labelOf = (state: BankCardState) =>
  state.kind === 'none' ? '' : bankLabel(state);

/** The bank on file: a way to change it for the owner, only said to everyone else. */
function BankRow({
  ours,
  reload,
}: {
  ours: Ours;
  reload: () => Promise<void>;
}) {
  const { read, state, mayChange } = ours.form;
  if (read.kind === 'loading')
    return (
      <Panel>
        <Bones heights={[44]} label="Loading your bank account" on="sheet" />
      </Panel>
    );
  if (read.kind === 'failed')
    return (
      <Panel>
        <Problem>Your bank account didn’t load.</Problem>
        <Acts>
          <Button label="Try again" small onPress={() => void reload()} />
        </Acts>
      </Panel>
    );
  return (
    <Panel style={styles.bank}>
      <Row
        on="sheet"
        first
        title="Bank account"
        small={labelOf(state)}
        onPress={mayChange ? ours.open : undefined}
      />
    </Panel>
  );
}

/** Every withdrawal, newest first; each opens its own sheet. */
function Withdrawals({
  organisationId,
  at,
  askingRef,
}: {
  organisationId: string;
  /** When the totals were last read: the list is read again with them. */
  at: number;
  askingRef: RefObject<Asking>;
}) {
  const t = useTheme();
  const { rows, next, failed, moreFailed, load, more } =
    useGivingWithdrawals(organisationId);
  const [open, setOpen] = useState<OrganisationWithdrawalRow | null>(null);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  // Read again with the totals, unless someone has read on past the first page.
  const seen = useRef(at);
  const readOn = useRef(false);
  useEffect(() => {
    if (seen.current === at) return;
    seen.current = at;
    if (!readOn.current) void load();
  }, [at, load]);
  // A request whose answer never came is in the list now: the next is a new one.
  useEffect(() => {
    if (!rows) return;
    const { kept, known } = askingRef.current;
    askingRef.current = {
      kept: kept && hasArrived(kept, rows, known) ? null : kept,
      known: new Set([...(known ?? []), ...rows.map((row) => row.groupId)]),
    };
  }, [rows, askingRef]);
  const showMore = async () => {
    setBusy(true);
    readOn.current = true;
    await more();
    setBusy(false);
  };
  return (
    <Card title="Withdrawals" testID="giving-withdrawals">
      {!rows ? (
        failed ? (
          <>
            <Txt color={t.cardQuiet} accessibilityLiveRegion="assertive">
              They didn’t load.
            </Txt>
            <Acts>
              <Button
                label="Try again"
                kind="white"
                small
                onPress={() => void load()}
              />
            </Acts>
          </>
        ) : (
          <Bones heights={[48, 48]} label="Loading withdrawals" />
        )
      ) : rows.length === 0 ? (
        <Txt color={t.cardQuiet}>None yet.</Txt>
      ) : (
        rows.map((row, i) => {
          const { tag, title } = wentWords(row.status);
          return (
            <Row
              key={row.groupId}
              first={i === 0}
              title={whenAt(row.createdAt)}
              small={tag ? undefined : title}
              onPress={() => {
                setOpen(row);
                setShown(true);
              }}
              end={
                <View style={styles.end}>
                  <Txt weight={700} color={t.cardInk}>
                    <Money minor={row.amountMinor} />
                  </Txt>
                  {tag && <Tag tone={tag.tone}>{tag.text}</Tag>}
                </View>
              }
            />
          );
        })
      )}
      {next && (
        <View style={styles.more}>
          {moreFailed && (
            <Txt color={t.cardQuiet} accessibilityLiveRegion="assertive">
              The rest didn’t load.
            </Txt>
          )}
          <Button
            label={moreFailed ? 'Try again' : 'Show more'}
            kind="card"
            small
            full
            busy={busy}
            onPress={() => void showMore()}
          />
        </View>
      )}
      {open && (
        <Went
          // As the list has it now.
          row={rows?.find((row) => row.groupId === open.groupId) ?? open}
          open={shown}
          onClose={() => setShown(false)}
        />
      )}
    </Card>
  );
}

const PART: Record<
  OrganisationWithdrawalRow['parts'][number]['status'],
  string
> = {
  requested: 'on its way',
  processing: 'on its way',
  paid: 'paid',
  failed: 'came back',
};

/** One withdrawal: where it is, and each payment when it went as more than one. */
function Went({
  row,
  open,
  onClose,
}: {
  row: OrganisationWithdrawalRow;
  open: boolean;
  onClose: () => void;
}) {
  const { title, words } = wentWords(row.status);
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      <Big on="sheet">
        <Money minor={row.amountMinor} />
      </Big>
      {words !== '' && <Soft>{words}</Soft>}
      <View style={styles.facts}>
        {row.parts.length > 1 &&
          row.parts.map((part, i) => (
            <Pair key={i} label={`Payment ${i + 1}, ${PART[part.status]}`}>
              <Money minor={part.amountMinor} />
            </Pair>
          ))}
        <Pair label="Asked for">{whenAt(row.createdAt)}</Pair>
        {row.feeMinor !== '0' && (
          <Pair label="Bank transfer fee">
            <Money minor={row.feeMinor} />
          </Pair>
        )}
        <Pair label="Reference">{row.reference}</Pair>
      </View>
      <SheetActs>
        <Button label="Done" full onPress={onClose} />
      </SheetActs>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  none: { alignItems: 'center', gap: 6 },
  bank: { paddingVertical: 8 },
  end: { alignItems: 'flex-end', gap: 4 },
  more: { gap: 6, marginTop: 10 },
  facts: { marginTop: 12 },
  withdraw: { marginBottom: 16 },
});
