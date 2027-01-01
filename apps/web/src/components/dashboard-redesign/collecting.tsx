'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  CollectBankState,
  CollectMoveView,
  CollectStatusView,
} from '@tipme/contracts';
import { CollectBankForm } from '@/app/dashboard/withdraw/collect-bank-form';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { usePanel } from '@/components/dashboard/use-panel';
import {
  MOVE_FINISHED,
  moveBlockedWords,
  moveLimitLine,
  moveReasons,
  moveScreen,
} from '@/lib/collect-move';
import { apiFetch } from '@/lib/session-client';
import { usePayoutBanks } from '@/lib/use-payout-banks';
import { Bone, LoadFailedCard } from './parts';

type Offer = Extract<CollectMoveView, { state: 'offered' }>;

/**
 * Moving an older account to You collect (board batch 50, approved 1 Jan 2027): what they gain, their
 * bank, and where it stands. Adding the bank is what takes the offer up; until then nothing changes.
 */
export function RedesignCollecting() {
  // Not read again by itself: it would change under someone typing.
  const move = usePanel<CollectMoveView>('/v1/me/collect/move', {
    resync: false,
  });
  const [settingUp, setSettingUp] = useState(false);
  // What the add answered, over whatever was read before it.
  const [added, setAdded] = useState<CollectBankState | null>(null);
  const finish = (bank: CollectBankState) => {
    setAdded(bank);
    try {
      // Home says it too, for the rest of this visit.
      sessionStorage.setItem(MOVE_FINISHED, '1');
    } catch {
      // Private browsing can refuse it; this page says it already.
    }
  };

  let body: ReactNode;
  if (added) body = <Finished bank={added} />;
  else if (move.error === 'load')
    body = <LoadFailedCard onRetry={move.reload} />;
  else
    switch (moveScreen(move.data, settingUp)) {
      case 'moved':
        body = <Moved onAdded={finish} />;
        break;
      case 'offer':
        body = (
          <What offer={move.data as Offer} onSetUp={() => setSettingUp(true)} />
        );
        break;
      case 'form':
        body = (
          <Bank
            offer={move.data as Offer}
            onAdded={finish}
            onRefused={() => void move.reload()}
          />
        );
        break;
      case 'blocked': {
        const words = moveBlockedWords((move.data as Offer).blocked ?? '');
        body = <Said title="Not just yet" {...words} />;
        break;
      }
      case 'ended':
        body = (
          <Said
            title="This offer has ended"
            body="Your page works as it did. Nothing changed."
          />
        );
        break;
      case 'none':
        body = (
          <Said title="Nothing to set up" body="Your page works as it is." />
        );
        break;
      default:
        body = <Loading />;
    }
  return (
    <>
      <Link className="dr-back" href="/dashboard">
        <NavIcon name="chev" />
        Home
      </Link>
      <div className="dr-title">
        <h1>How your tips are collected</h1>
      </div>
      {body}
    </>
  );
}

const Loading = () => (
  <div role="status" className="dr-panel dr-move dr-bones">
    <span className="sr-only">Loading</span>
    <Bone height={24} width="50%" />
    <Bone height={52} />
    <Bone height={52} />
    <Bone height={52} />
  </div>
);

function What({ offer, onSetUp }: { offer: Offer; onSetUp: () => void }) {
  return (
    <section className="dr-panel dr-move" aria-labelledby="dr-move">
      <span className="dr-move__tag">Recommended</span>
      <h2 id="dr-move" className="dr-move__lead">
        Let supporters pay right on your page
      </h2>
      <ul className="dr-move__why">
        {moveReasons(offer.takingTips).map(({ title, body }) => (
          <li key={title}>
            <NavIcon name="check" />
            <div>
              <b>{title}</b>
              <p>{body}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="dr-move__note">{moveLimitLine(offer.limits)}</p>
      <button type="button" className="dr-btn dr-btn--black" onClick={onSetUp}>
        Set it up
      </button>
      <Link className="dr-btn dr-btn--quiet" href="/dashboard">
        Not now
      </Link>
    </section>
  );
}

/** One thing said, and one way on. Focus comes here: what was being done has gone. */
function Said({
  title,
  body,
  action = { label: 'Go to Home', href: '/dashboard' },
}: {
  title: string;
  body: string;
  action?: { label: string; href: string };
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className="dr-panel dr-move">
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
      <p className="dr-soft">{body}</p>
      <Link className="dr-btn dr-btn--black" href={action.href}>
        {action.label}
      </Link>
    </section>
  );
}

/** They have moved, and their bank is ready or being checked. */
function Finished({ bank }: { bank: CollectBankState }) {
  return bank === 'verified' ? (
    <Said title="You’re all set" body="New tips are collected by TipMe." />
  ) : (
    <Said
      title="We’re checking your details"
      body="New tips are collected by TipMe already. We’ll email you once your bank is ready."
    />
  );
}

/** Where the bank stands on You collect: null with none, or nothing to read. */
const bankOf = (collect: CollectStatusView): CollectBankState | null =>
  collect.verified ? 'verified' : (collect.bank?.state ?? null);

function Bank({
  offer,
  onAdded,
  onRefused,
}: {
  offer: Offer;
  onAdded: (bank: CollectBankState) => void;
  onRefused: () => void;
}) {
  const banks = usePayoutBanks();
  // No answer came. The form keeps its words, and a bank that was saved all the same ends it.
  const look = async () => {
    const read = await apiFetch<CollectStatusView>('/v1/me/collect');
    const bank = read.ok ? bankOf(read.data) : null;
    if (bank) onAdded(bank);
  };
  return (
    <section className="dr-panel dr-move">
      <CollectBankForm
        bank={null}
        read={offer}
        bankList={banks.state}
        onRetryBanks={banks.retry}
        onCheckAgain={look}
        onAdded={(bank) => (bank ? onAdded(bank) : void look())}
        move={{ id: offer.id, onRefused }}
      />
    </section>
  );
}

/** They moved on an earlier visit: where their bank stands, or the bank itself when it was refused. */
function Moved({ onAdded }: { onAdded: (bank: CollectBankState) => void }) {
  const collect = usePanel<CollectStatusView>('/v1/me/collect', {
    resync: false,
  });
  const banks = usePayoutBanks();
  if (collect.error === 'load')
    return <LoadFailedCard onRetry={collect.reload} />;
  if (!collect.data) return <Loading />;
  const bank = bankOf(collect.data);
  if (bank) return <Finished bank={bank} />;
  return (
    <section className="dr-panel dr-move">
      <CollectBankForm
        bank={null}
        read={collect.data}
        bankList={banks.state}
        onRetryBanks={banks.retry}
        onCheckAgain={collect.reload}
        onAdded={(state) => (state ? onAdded(state) : void collect.reload())}
      />
    </section>
  );
}
