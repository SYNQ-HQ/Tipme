'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type {
  OpsMoney,
  OpsMoneyPartner,
  OpsTransactionRow,
} from '@tipme/contracts';
import { Money } from '@/components/money';
import { can, useOpsAccess } from '@/lib/ops-client';
import {
  accountLines,
  canWords,
  checkLines,
  latestWords,
  matchWords,
  mismatchWords,
  moneyHead,
  sumLines,
  whatToDo,
  type CheckLine,
} from '@/lib/ops-money-view';
import { timeWords } from '@/lib/ops-transactions-view';
import { opsFetch } from '@/lib/ops-staff-api';
import { FreezeWithdrawals } from './freeze-withdrawals';
import {
  LookBanner,
  LookCard,
  LookHead,
  LookRow,
  LookSheet,
  LookTable,
  LookTag,
  useLookPill,
} from './ops-look';
import {
  moneyHref,
  TransactionSheet,
  type OpenTransaction,
} from './transaction-sheet';
import { TransactionStatus } from './transaction-status';

type Kind = 'person' | 'business';
type Read = { money: OpsMoney; at: string } | 'failed' | 'missing' | null;

const READY = 'Ready to withdraw:';
const LIST = {
  person: { href: '/ops/users', label: 'People' },
  business: { href: '/ops/businesses', label: 'Businesses' },
} as const;

/**
 * One person's or business's money (board batch 54, approved 2 Jan 2027), for private.view: whether
 * they can withdraw and why, where it all went, their latest, how they are set up, and the one thing
 * to do. TipMe's own records show at once; what the payment partner says follows, and nothing waits
 * on it. Every read is audited by the server, and none of them changes anything.
 */
export function MoneyScreen({ kind, id }: { kind: Kind; id: string }) {
  const access = useOpsAccess();
  const allowed = can(access, 'private.view');
  const path = `/v1/ops/${kind === 'person' ? 'users' : 'businesses'}/${encodeURIComponent(id)}/money`;
  const [read, setRead] = useState<Read>(null);
  const [partner, setPartner] = useState<OpsMoneyPartner | null | undefined>();
  const [opened, setOpened] = useState<OpenTransaction | null>(null);
  const [stopping, setStopping] = useState(false);

  const askPartner = useCallback(
    () =>
      opsFetch<OpsMoneyPartner | null>(`${path}/partner`).then((answer) =>
        setPartner(
          answer.ok
            ? answer.data
            : { checkedAt: new Date().toISOString(), reading: null },
        ),
      ),
    [path],
  );
  const load = useCallback(
    () =>
      opsFetch<OpsMoney>(path).then((answer) => {
        if (answer.ok)
          setRead({ money: answer.data, at: new Date().toISOString() });
        else
          setRead((was) =>
            was && typeof was === 'object'
              ? was
              : answer.status === 404
                ? 'missing'
                : 'failed',
          );
        return answer.ok;
      }),
    [path],
  );
  useEffect(() => {
    if (!allowed) return;
    void load().then((found) => {
      if (found) void askPartner();
    });
  }, [allowed, load, askPartner]);

  const back = LIST[kind];
  const page = (children: ReactNode) => (
    <div className="dp ops-now ops-tx ops-tx-money">
      <BackTo href={back.href} label={back.label} />
      {children}
    </div>
  );
  const unread = kind === 'person' ? 'Their money' : 'Its money';
  if (!allowed)
    return page(
      <>
        <LookHead
          title={unread}
          hi={READY}
          minor={null}
          say="Hidden for your role."
        />
        <LookBanner icon="lock" title="Not part of your role">
          Seeing one person’s money needs the “private.view” permission.
        </LookBanner>
      </>,
    );
  if (read === null)
    return page(
      <>
        <LookHead
          title={unread}
          hi={READY}
          minor={null}
          say="Reading their money."
        />
        <p className="ops-mute" role="status">
          Loading their money
        </p>
      </>,
    );
  if (read === 'failed' || read === 'missing')
    return page(
      <>
        <LookHead title={unread} hi={READY} minor={null} say="Not read yet." />
        {read === 'missing' ? (
          <LookBanner icon="info" title="Nobody here">
            There is no {kind === 'person' ? 'account' : 'business'} at this
            address. Find them from the list.
          </LookBanner>
        ) : (
          <LookBanner
            icon="info"
            title="We couldn’t load their money"
            action={{
              label: 'Try again',
              onClick: () => {
                setRead(null);
                void load().then((found) => {
                  if (found) void askPartner();
                });
              },
            }}
          >
            The connection may have dropped. Nothing was changed.
          </LookBanner>
        )}
      </>,
    );

  const { money, at } = read;
  const now = Date.parse(at);
  const { owner } = money;
  const head = moneyHead(money, partner);
  const mismatch = mismatchWords(partner);
  const biz = kind === 'business';
  return page(
    <>
      <LookHead
        title={owner.name}
        hi={READY}
        minor={head.minor}
        say={head.say}
      />
      <p className="ops-tx-tags">
        {[
          biz ? 'Business' : owner.handle ? `@${owner.handle}` : 'No page yet',
          owner.plan === 'pro' ? (biz ? 'Business Pro' : 'Pro') : 'Free',
          ...(owner.collection
            ? [
                owner.collection === 'collect'
                  ? 'You collect'
                  : 'Account collects',
              ]
            : []),
        ].map((word) => (
          <span key={word} className="ops-tag ops-plain">
            {word}
          </span>
        ))}
      </p>
      {mismatch && (
        <LookBanner icon="info" title="The amounts don’t match">
          {mismatch}
        </LookBanner>
      )}
      <div className="ops-tx-two">
        <CanWithdraw money={money} partner={partner} at={at} now={now} />
        <WhereItWent
          money={money}
          partner={partner}
          onCheck={() => {
            setPartner(undefined);
            void askPartner();
          }}
        />
      </div>
      <Latest money={money} now={now} onOpen={setOpened} />
      <div className="ops-tx-two">
        <LookCard title="Payment setup">
          {accountLines(money, partner).map((line) => (
            <LookRow
              key={line.title}
              label={line.title}
              right={line.tag && <LookTag word={line.tag} />}
            >
              {line.says}
            </LookRow>
          ))}
        </LookCard>
        <HelpThem money={money} id={id} onStop={() => setStopping(true)} />
      </div>
      <TransactionSheet
        open={opened}
        onClose={() => setOpened(null)}
        onOpen={setOpened}
        here={
          moneyHref({
            kind,
            name: owner.name,
            handle: owner.handle,
            money: biz ? { businessId: id } : { userId: id },
          }) ?? undefined
        }
      />
      <LookSheet
        open={stopping}
        onClose={() => {
          setStopping(false);
          // It may be stopped now: the page says what is true.
          void load();
        }}
        title="Stop their withdrawals"
        testId="stop-sheet"
      >
        {stopping && (
          <FreezeWithdrawals
            path={
              owner.profileId
                ? `/v1/ops/pages/${owner.profileId}/withdrawal-freeze`
                : `/v1/ops/users/${id}/withdrawal-freeze`
            }
            userId={id}
            mayEndSessions={can(access, 'recoveries.manage')}
          />
        )}
      </LookSheet>
    </>,
  );
}

function BackTo({ href, label }: { href: string; label: string }) {
  const pill = useLookPill();
  return (
    <p className="ops-tx-back">
      <Link className={pill('quiet')} href={href}>
        ‹ {label}
      </Link>
    </p>
  );
}

const MARKS: Record<CheckLine['state'], string> = {
  yes: '✓',
  no: '!',
  unknown: '?',
  asking: '…',
};

function CanWithdraw({
  money,
  partner,
  at,
  now,
}: {
  money: OpsMoney;
  partner: OpsMoneyPartner | null | undefined;
  at: string;
  now: number;
}) {
  const pill = useLookPill();
  const mayOpen = can(useOpsAccess(), 'issues.view');
  const words = canWords(money, partner, at);
  const todo = whatToDo(money, partner);
  const hold = money.checks.find((check) => check.key === 'hold');
  const issueId = hold?.key === 'hold' ? hold.issueId : null;
  return (
    <LookCard
      title={words.title}
      right={<span className="ops-mute">{words.read}</span>}
    >
      <ul className="ops-tx-checks">
        {checkLines(money, partner, now).map((line) => (
          <li key={line.key} data-state={line.state}>
            <span className="ops-tx-mark" aria-hidden="true">
              {MARKS[line.state]}
            </span>
            <div>
              <b>{line.title}</b>
              <small>{line.says}</small>
            </div>
            {line.state === 'yes' ? (
              <span className="dp-sr sr-only">Yes</span>
            ) : line.state === 'no' ? (
              <LookTag word="No" />
            ) : line.state === 'unknown' ? (
              <LookTag word="Not known" />
            ) : (
              <span className="dp-sr sr-only">Checking</span>
            )}
          </li>
        ))}
      </ul>
      {todo && (
        <div className="ops-tx-todo">
          <b>What to do</b>
          <p>{todo}</p>
        </div>
      )}
      {issueId && mayOpen && (
        <p className="ops-tx-acts">
          <Link className={pill('main')} href={`/ops/issues/${issueId}`}>
            Open the issue
          </Link>
        </p>
      )}
    </LookCard>
  );
}

function WhereItWent({
  money,
  partner,
  onCheck,
}: {
  money: OpsMoney;
  partner: OpsMoneyPartner | null | undefined;
  onCheck: () => void;
}) {
  const pill = useLookPill();
  const match = matchWords(money, partner);
  return (
    <LookCard
      title={
        money.owner.kind === 'business'
          ? 'Where its money went'
          : 'Where their money went'
      }
    >
      <dl className="ops-tx-sums">
        {sumLines(money).map((line) => (
          <div key={line.title} data-total={line.total}>
            <dt>{line.title}</dt>
            <dd>
              <Money minor={line.minor} />
            </dd>
          </div>
        ))}
      </dl>
      {match && (
        <LookRow
          label="With our payment partner"
          right={
            match.minor !== null ? (
              <span className="ops-tx-match">
                <Money minor={match.minor} />
                {match.tag && <LookTag word={match.tag} />}
              </span>
            ) : (
              partner && (
                <button
                  type="button"
                  className={pill('quiet')}
                  onClick={onCheck}
                >
                  Check again
                </button>
              )
            )
          }
        >
          {match.says}
        </LookRow>
      )}
    </LookCard>
  );
}

function Latest({
  money,
  now,
  onOpen,
}: {
  money: OpsMoney;
  now: number;
  onOpen: (next: OpenTransaction) => void;
}) {
  const pill = useLookPill();
  const maySearch = can(useOpsAccess(), 'search.view');
  const { owner, latest } = money;
  const find = owner.handle ? `@${owner.handle}` : owner.name;
  const cells = (row: OpsTransactionRow) => {
    const [what, minor] = latestWords(row);
    return [
      what,
      <Money key="amount" minor={minor} />,
      <TransactionStatus key="status" row={row} />,
      timeWords(row.at, now),
    ];
  };
  return (
    <LookCard
      title="Latest"
      right={
        latest.length > 0 &&
        maySearch && (
          <Link
            className={pill('quiet')}
            // A business's own tips are its staff's, so its list starts at its withdrawals.
            href={`/ops/transactions?${new URLSearchParams(
              owner.kind === 'business'
                ? { kind: 'withdrawals', q: find }
                : { q: find },
            ).toString()}`}
          >
            See all
          </Link>
        )
      }
    >
      {latest.length === 0 ? (
        <p className="ops-mute">No tips or withdrawals yet.</p>
      ) : (
        <LookTable
          label="Their latest tips and withdrawals"
          head={['What', 'Amount', 'Status', 'When']}
          rows={latest.map((row) => ({
            key: `${row.kind}/${row.id}`,
            cells: cells(row),
            onOpen: () => onOpen({ kind: row.kind, id: row.id }),
          }))}
        />
      )}
    </LookCard>
  );
}

/** The ways to help that already exist elsewhere, each only for who may use it. */
function HelpThem({
  money,
  id,
  onStop,
}: {
  money: OpsMoney;
  id: string;
  onStop: () => void;
}) {
  const access = useOpsAccess();
  const pill = useLookPill();
  const { owner } = money;
  if (owner.kind === 'business')
    return can(access, 'search.view') ? (
      <LookCard title="Help them">
        <LookRow
          label="Their business"
          right={
            <Link className={pill('main')} href={`/ops/businesses/${id}`}>
              Open business
            </Link>
          }
        >
          Places, managers, plan and daily limit
        </LookRow>
      </LookCard>
    ) : null;
  const mayStop = can(access, 'payouts.resolve');
  const hold = money.checks.find((check) => check.key === 'hold');
  const stopped = hold?.key === 'hold' && hold.issueId !== null;
  if (!owner.handle && !mayStop && !stopped) return null;
  return (
    <LookCard title="Help them">
      {owner.handle && (
        <LookRow
          label="Their page"
          right={
            <Link
              className={pill('main')}
              href={`/ops/pages?handle=${encodeURIComponent(owner.handle)}`}
            >
              Open page
            </Link>
          }
        >
          Plan, username, photos and reset
        </LookRow>
      )}
      {stopped ? (
        <LookRow label="Withdrawals are stopped">
          They start again when the issue is closed
        </LookRow>
      ) : (
        mayStop && (
          <LookRow
            label="Stop their withdrawals"
            right={
              <button type="button" className={pill('quiet')} onClick={onStop}>
                Stop…
              </button>
            }
          >
            For a reported takeover. Asks for a reason
          </LookRow>
        )
      )}
    </LookCard>
  );
}
