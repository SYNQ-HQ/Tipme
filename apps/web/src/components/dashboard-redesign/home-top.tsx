'use client';
import Link from 'next/link';
import type { MyTipRow } from '@tipme/contracts';
import {
  NavIcon,
  type NavIconName,
} from '@/components/dashboard-poster/nav-icons';
import { noteWhen, OFFLINE_WITHDRAW } from '@/lib/poster-home';
import type { HomeAction, SetupRow } from '@/lib/redesign-home';
import { Bone, CardLink, GoRow, Money } from './parts';
import { TipRow } from './tip-row';

const ICON: Record<HomeAction, NavIconName> = {
  withdraw: 'withdraw',
  share: 'share',
  bank: 'bank',
  qr: 'qr',
  page: 'pen',
  live: 'eye',
};

/** The jobs people come for: one main button, then the rest. */
export function HomeActions({
  main,
  rest,
  settled,
  online,
  checkFirst,
  bankHref,
  pageHref,
  onShare,
  onMoney,
}: {
  main: HomeAction;
  rest: HomeAction[];
  /** What can be withdrawn is known, so no button flashes and then changes. */
  settled: boolean;
  online: boolean;
  /** Withdraw waits for "Check again" in the line above. */
  checkFirst: boolean;
  /** Where the bank is added when that isn't Withdraw's own form (an older, direct account). */
  bankHref: string;
  pageHref: string;
  onShare: () => void;
  onMoney: (from: HTMLElement) => void;
}) {
  if (!settled)
    return (
      <div className="dr-jobs-wait" role="status">
        <span className="sr-only">Checking what you can withdraw</span>
        <Bone height={60} />
      </div>
    );
  const HREF: Record<Exclude<HomeAction, 'share' | 'withdraw'>, string> = {
    bank: bankHref,
    qr: '/dashboard/qr',
    page: pageHref,
    live: '/dashboard/settings#page',
  };
  const LABEL: Record<HomeAction, string> = {
    withdraw: 'Withdraw',
    share: main === 'share' ? 'Share my link' : 'Share link',
    bank: 'Add my bank',
    qr: 'Show QR',
    page: 'Edit page',
    live: 'Make my page live',
  };
  return (
    <nav className="dr-jobs" aria-label="Quick actions">
      {[main, ...rest].map((action, i) => {
        const className = i === 0 ? 'dr-job dr-job--main' : 'dr-job';
        const inside = (words: string) => (
          <>
            <NavIcon name={ICON[action]} />
            <span>{words}</span>
          </>
        );
        if (action === 'share')
          return (
            <button
              key={action}
              type="button"
              className={className}
              onClick={onShare}
            >
              {inside(LABEL.share)}
            </button>
          );
        if (action === 'withdraw' && (!online || checkFirst))
          return (
            <button key={action} type="button" className={className} disabled>
              {inside(online ? LABEL.withdraw : OFFLINE_WITHDRAW)}
            </button>
          );
        if (
          action === 'withdraw' ||
          (action === 'bank' && bankHref === '/dashboard/withdraw')
        )
          return (
            <button
              key={action}
              type="button"
              className={className}
              onClick={(e) => onMoney(e.currentTarget)}
            >
              {inside(LABEL[action])}
            </button>
          );
        return (
          <Link key={action} className={className} href={HREF[action]}>
            {inside(LABEL[action])}
          </Link>
        );
      })}
    </nav>
  );
}

/** The newest note, on lilac; Read opens all of it. */
export function NoteCard({
  note,
  now,
  onOpen,
}: {
  note: MyTipRow;
  now: number;
  onOpen: (tipId: string, from: HTMLElement) => void;
}) {
  return (
    <button
      type="button"
      className="dr-note"
      onClick={(e) => onOpen(note.tipId, e.currentTarget)}
    >
      <span className="dr-note__words">{note.note}</span>
      <span className="dr-note__foot">
        <span>
          {note.supporterLabel ?? 'Anonymous'}
          <small>
            You kept <Money minor={note.netMinor} />.{' '}
            {noteWhen(note.at, new Date(now))}
          </small>
        </span>
        <em>Read</em>
      </span>
    </button>
  );
}

export function EarlierTips({
  title,
  tips,
  failed,
  now,
  onRetry,
  onOpen,
}: {
  title: string;
  tips: MyTipRow[] | null;
  failed: boolean;
  now: number;
  onRetry: () => Promise<void>;
  onOpen: (tipId: string, from: HTMLElement) => void;
}) {
  return (
    <section className="dr-card" aria-labelledby="dr-earlier">
      <div className="dr-card__top">
        <h2 id="dr-earlier">{title}</h2>
        <CardLink href="/dashboard/tips">See all</CardLink>
      </div>
      {tips ? (
        tips.length > 0 ? (
          tips.map((tip) => (
            <TipRow key={tip.tipId} tip={tip} now={now} onOpen={onOpen} />
          ))
        ) : (
          <p className="dr-quiet">Your next tips will show here.</p>
        )
      ) : failed ? (
        <p>
          Couldn’t load your tips.{' '}
          <button
            type="button"
            className="dr-textbtn"
            onClick={() => void onRetry()}
          >
            Try again
          </button>
        </p>
      ) : (
        <div className="dr-bones" role="status">
          <span className="sr-only">Loading your tips</span>
          <Bone height={48} />
          <Bone height={48} />
          <Bone height={48} />
        </div>
      )}
    </section>
  );
}

/** What is left to set up, each step with where to do it. */
export function SetupCard({
  title,
  rows,
  onShare,
}: {
  title: string;
  rows: SetupRow[];
  onShare: () => void;
}) {
  return (
    <section
      className="dr-card dr-setup"
      aria-labelledby="dr-setup"
      data-testid="home-setup"
    >
      <div className="dr-card__top">
        <h2 id="dr-setup">{title}</h2>
      </div>
      {rows.map((row) => {
        const mark = (
          <i className="dr-tick" data-done={row.done || undefined}>
            {row.done && <NavIcon name="check" />}
          </i>
        );
        const small = row.done ? 'Done' : row.small;
        return row.id === 'share' ? (
          <button
            key={row.id}
            type="button"
            className="dr-row dr-row--go"
            onClick={onShare}
          >
            {mark}
            <span className="dr-row__words">
              <b>{row.title}</b>
              <small>{small}</small>
            </span>
            <NavIcon name="chev" />
          </button>
        ) : (
          <GoRow
            key={row.id}
            title={row.title}
            small={small}
            href={row.href}
            mark={mark}
          />
        );
      })}
    </section>
  );
}
