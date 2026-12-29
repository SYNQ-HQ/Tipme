'use client';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { OrganisationWithdrawalRow } from '@tipme/contracts';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import {
  useGivingSettlement,
  useGivingWithdrawals,
} from '@/app/dashboard/giving/settlement/use-giving-settlement';
import { useOnline } from '@/components/use-online';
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
import { GivingBankSheet, useGivingBank } from './giving-bank';
import { GivingWithdraw } from './giving-withdraw';
import { Heart } from './heart';
import { Bone, LoadFailedCard, Money, Pair, Tag } from './parts';
import { Main, SetRow, SetSheet } from './settings-parts';

/** A withdrawal with no answer yet, and the ones the list had before it. */
export type Asking = {
  kept: KeptRequest | null;
  known: ReadonlySet<string> | null;
};

type Props = Pick<SectionHandles, 'organisation' | 'bank'> & {
  /** The address asks for the bank (`#bank`): its form opens when there is none yet. */
  toBank: boolean;
  /** Its part is the one on screen: it stays in the page behind the others. */
  shown: boolean;
};

/**
 * The redesigned Giving Money (batch 9, approved 27 Dec 2026): what is ready, the bank, each
 * withdrawal and how it all adds up. Every read, role check, limit and request is today's
 * (use-giving-settlement.ts, use-settlement-bank.ts); every amount is the API's.
 */
export function GivingMoney(props: Props) {
  if (props.organisation.status === 'pending')
    return (
      <section className="dr-card dr-give__none">
        <Heart mood="wonder" />
        <p className="dr-lead">Add your bank after TipMe verifies you</p>
        <p className="dr-quiet">
          The name on it must match your registered name.
        </p>
      </section>
    );
  return <Settled {...props} />;
}

function Settled({ organisation, bank, toBank, shown }: Props) {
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
  // Back from another part: read again.
  const was = useRef(shown);
  useEffect(() => {
    if (shown && !was.current) void reload();
    was.current = shown;
  }, [shown, reload]);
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
  // "See withdrawals": the list takes the focus as it is read again.
  const [toList, setToList] = useState(false);
  if (!data)
    return error ? (
      <LoadFailedCard onRetry={reload} />
    ) : (
      <section className="dr-card dr-bones" role="status">
        <span className="sr-only">Loading your money</span>
        <Bone height={28} width="40%" />
        <Bone height={54} width="70%" />
        <Bone height={52} />
        <Bone height={52} />
      </section>
    );
  if (data.scope === 'branch')
    return (
      <div className="dr-setcol">
        <section className="dr-card">
          <p className="dr-quiet">Given at your branch since the start</p>
          <p className="dr-biz__big">
            <Money minor={data.givenMinor} />
          </p>
          <div className="dr-biz__places">
            <Line title="TipMe’s fees" minor={data.giftFeesMinor} />
          </div>
        </section>
        <p className="dr-give__under">
          Withdrawals are for the owner, HQ admins and Finance.
        </p>
      </div>
    );

  const { totals, differences } = data;
  const { pending } = totals;
  const nothing = totals.givenMinor === '0';
  const paused = organisation.status === 'suspended';
  const { read, state } = ours.form;
  const missing = !paused && read.kind === 'ready' && state.kind === 'none';
  const note = bankNote(state, Math.max(ours.now, at));
  // While one account is set up another may be ready: the quote decides.
  const waits = note !== null && state.kind !== 'settingUp';
  return (
    <>
      <div className="dr-setcol">
        {missing ? (
          <AddBank ours={ours} />
        ) : (
          note &&
          !paused && (
            <section className="dr-panel" role="status">
              <h2>{note.title}</h2>
              <p className="dr-soft">{note.words}</p>
            </section>
          )
        )}
        {differences.length > 0 && (
          <section className="dr-panel dr-biz__slip" role="status">
            <p>
              <b>We’re checking a difference in our records.</b> We’ll tell you
              when it’s sorted. You don’t need to do anything.
            </p>
          </section>
        )}
        {!(missing && nothing) && (
          <section className="dr-card" aria-label="Ready">
            <p className="dr-quiet">Ready to withdraw</p>
            <p className="dr-biz__big">
              <Money minor={pending.inAccountMinor} />
            </p>
            {nothing ? (
              <p className="dr-quiet">Gifts show here once they’re ready.</p>
            ) : paused ? (
              <p className="dr-quiet">
                TipMe paused this organisation, so you can’t withdraw for now.
              </p>
            ) : mayWithdraw ? (
              // The panel above says what it waits for.
              !missing &&
              !waits && (
                <button
                  type="button"
                  className="dr-btn dr-btn--white"
                  disabled={!online}
                  onClick={() => {
                    setToList(false);
                    setSheet(true);
                  }}
                >
                  Withdraw
                </button>
              )
            ) : (
              mayWithdrawKnown && (
                <p className="dr-quiet">
                  {organisation.role === 'hq_admin'
                    ? 'Only the owner can withdraw. They can let you do it too.'
                    : 'Only the owner, and HQ admins they choose, can withdraw.'}
                </p>
              )
            )}
            {(pending.inWithdrawalMinor !== '0' ||
              pending.heldMinor !== '0') && (
              <div className="dr-biz__places">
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
              </div>
            )}
          </section>
        )}
        {!paused && !missing && <BankRow ours={ours} reload={bank.reload} />}
        {!nothing && (
          <>
            <Withdrawals
              // Asked for a new one: read from the top again.
              key={asked}
              organisationId={organisation.id}
              at={at}
              askingRef={askingRef}
              toList={toList}
            />
            <section className="dr-card" aria-label="Since the start">
              <div className="dr-card__top">
                <h2>Since the start</h2>
              </div>
              <div className="dr-give__sums">
                {sinceStart(totals).map((line) => (
                  <Line
                    key={line.label}
                    title={line.label}
                    minor={line.minor}
                    less={line.less}
                  />
                ))}
              </div>
            </section>
          </>
        )}
      </div>
      {/* Beside the column: its spacing would move them off the middle. */}
      {sheet && (
        <GivingWithdraw
          organisationId={organisation.id}
          online={online}
          askingRef={askingRef}
          onClose={() => setSheet(false)}
          onSee={() => {
            setSheet(false);
            setToList(true);
            onAsked();
          }}
          onAsked={onAsked}
        />
      )}
      <GivingBankSheet ours={ours} online={online} />
    </>
  );
}

/** One line of money: what it is, and how much. */
const Line = ({
  title,
  small,
  minor,
  less = false,
}: {
  title: string;
  small?: string;
  minor: string;
  /** Taken away from what was given. */
  less?: boolean;
}) => (
  <div className="dr-row">
    <span className="dr-row__words">
      <b>{title}</b>
      {small && <small>{small}</small>}
    </span>
    <b>
      {less && minor !== '0' && (
        <>
          <span aria-hidden="true">−</span>
          <span className="sr-only">minus </span>
        </>
      )}
      <Money minor={minor} />
    </b>
  </div>
);

type Ours = ReturnType<typeof useGivingBank>;

/** No bank yet, or the last one had someone else's name on it. */
function AddBank({ ours }: { ours: Ours }) {
  const { refused, mayChange } = ours.form;
  return (
    <section id="bank" className="dr-panel" role="status">
      <h2>
        {refused ? 'That bank account wasn’t added' : 'Where should gifts go?'}
      </h2>
      <p className="dr-soft">
        {refused
          ? 'The name on it didn’t match your registered name. Try another account in your registered name.'
          : 'Add a bank account in your registered name. We check that they match.'}
      </p>
      {mayChange ? (
        <div className="dr-acts">
          <button
            type="button"
            className="dr-btn dr-btn--purple"
            onClick={ours.open}
          >
            Add bank account
          </button>
        </div>
      ) : (
        <p className="dr-soft">Only the owner can add it.</p>
      )}
    </section>
  );
}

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
      <section className="dr-panel dr-bones" role="status">
        <span className="sr-only">Loading your bank account</span>
        <Bone height={44} />
      </section>
    );
  if (read.kind === 'failed')
    return (
      <section className="dr-panel" role="alert">
        <p className="dr-soft">Your bank account didn’t load.</p>
        <div className="dr-acts">
          <button
            type="button"
            className="dr-btn dr-btn--black dr-btn--small"
            onClick={() => void reload()}
          >
            Try again
          </button>
        </div>
      </section>
    );
  const name = labelOf(state);
  return (
    <section id="bank" className="dr-panel dr-setlist" aria-label="Your bank">
      {mayChange ? (
        <SetRow title="Bank account" now={name} onClick={ours.open} />
      ) : (
        <div className="dr-row">
          <span className="dr-row__words">
            <b>Bank account</b>
            <small>{name}</small>
          </span>
        </div>
      )}
    </section>
  );
}

const labelOf = (state: BankCardState) =>
  state.kind === 'none' ? '' : bankLabel(state);

/** Every withdrawal, newest first; each opens its own sheet. */
function Withdrawals({
  organisationId,
  at,
  askingRef,
  toList,
}: {
  organisationId: string;
  /** When the totals were last read: the list is read again with them. */
  at: number;
  askingRef: RefObject<Asking>;
  /** Opened from "See withdrawals": its heading takes the focus. */
  toList: boolean;
}) {
  const id = useId();
  const { rows, next, failed, moreFailed, load, more } =
    useGivingWithdrawals(organisationId);
  const [open, setOpen] = useState<string | null>(null);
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
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (toList) heading.current?.focus();
  }, [toList]);
  const list = useRef<HTMLUListElement>(null);
  /** The row to go on from once "Show more" has nothing left and goes. */
  const goOn = useRef<number | null>(null);
  useEffect(() => {
    if (goOn.current === null || next) return;
    list.current?.children[goOn.current]?.querySelector('button')?.focus();
    goOn.current = null;
  }, [rows, next]);
  const showMore = async () => {
    if (busy) return;
    setBusy(true);
    readOn.current = true;
    goOn.current = rows?.length ?? 0;
    await more();
    setBusy(false);
  };
  const shown = rows?.find(({ groupId }) => groupId === open);
  return (
    <section className="dr-card" aria-labelledby={id}>
      <div className="dr-card__top">
        <h2 id={id} ref={heading} tabIndex={-1}>
          Withdrawals
        </h2>
      </div>
      {!rows ? (
        failed ? (
          <div role="alert">
            <p className="dr-quiet">They didn’t load.</p>
            <div className="dr-acts">
              <button
                type="button"
                className="dr-btn dr-btn--white dr-btn--small"
                onClick={() => void load()}
              >
                Try again
              </button>
            </div>
          </div>
        ) : (
          <div role="status" className="dr-bones">
            <span className="sr-only">Loading withdrawals</span>
            <Bone height={48} />
            <Bone height={48} />
          </div>
        )
      ) : rows.length === 0 ? (
        <p className="dr-quiet">None yet.</p>
      ) : (
        <ul ref={list} className="dr-give__went">
          {rows.map((row) => {
            const { tag, title } = wentWords(row.status);
            return (
              <li key={row.groupId}>
                <button
                  type="button"
                  className="dr-row"
                  onClick={() => setOpen(row.groupId)}
                >
                  <span className="dr-row__words">
                    <b>{whenAt(row.createdAt)}</b>
                    {tag ? (
                      <Tag tone={tag.tone}>{tag.text}</Tag>
                    ) : (
                      <small>{title}</small>
                    )}
                  </span>
                  <b>
                    <Money minor={row.amountMinor} />
                  </b>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {next && (
        <>
          {moreFailed && (
            <p className="dr-quiet" role="alert">
              The rest didn’t load.
            </p>
          )}
          <button
            type="button"
            className="dr-btn dr-btn--full dr-btn--small"
            aria-busy={busy}
            onClick={() => void showMore()}
          >
            {moreFailed ? 'Try again' : 'Show more'}
          </button>
        </>
      )}
      {shown && <Went row={shown} onClose={() => setOpen(null)} />}
    </section>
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
  onClose,
}: {
  row: OrganisationWithdrawalRow;
  onClose: () => void;
}) {
  const { title, words } = wentWords(row.status);
  return (
    <SetSheet title={title} onClose={onClose}>
      <p className="dr-biz__big dr-biz__big--sheet">
        <Money minor={row.amountMinor} />
      </p>
      {words && <p className="dr-soft">{words}</p>}
      <dl className="dr-pairs">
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
      </dl>
      <Main type="button" onClick={onClose}>
        Done
      </Main>
    </SetSheet>
  );
}
