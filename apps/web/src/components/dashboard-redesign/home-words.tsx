'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { HomeLine, HomeNotice } from '@/lib/redesign-home';
import { whenAt } from '@/lib/redesign-withdraw';
import { Money } from './parts';

/** Opens Withdraw over Home: on the amount (null), or on one withdrawal. */
export type OpenMoney = (follow: string | null, from: HTMLElement) => void;

const MOVING = {
  way: 'is on its way to your bank',
  leaving: 'is leaving TipMe',
  review: 'is being checked',
} as const;

/** The one line under the balance. It keeps its height while there is nothing true to say yet. */
export function HomeSub({
  line,
  onCheck,
  onMoney,
}: {
  line: HomeLine | null;
  onCheck: () => Promise<void>;
  onMoney: OpenMoney;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="dr-sub" data-testid="home-line">
      {line && (
        <Words
          line={line}
          onMoney={onMoney}
          busy={busy}
          check={() => {
            if (busy) return;
            setBusy(true);
            void onCheck().finally(() => setBusy(false));
          }}
        />
      )}
    </div>
  );
}

function Words({
  line,
  busy,
  check,
  onMoney,
}: {
  line: HomeLine;
  busy: boolean;
  check: () => void;
  onMoney: OpenMoney;
}) {
  switch (line.kind) {
    case 'check-again':
      return (
        <>
          Something changed.{' '}
          <button
            type="button"
            className="dr-textbtn"
            aria-busy={busy}
            onClick={check}
          >
            Check again
          </button>
        </>
      );
    case 'way':
    case 'leaving':
    case 'review':
      return (
        <button
          type="button"
          className="dr-textbtn"
          onClick={(e) => onMoney(line.id, e.currentTarget)}
        >
          <Money minor={line.minor} /> {MOVING[line.kind]}
        </button>
      );
    case 'tip-checking':
      return (
        <>
          <Money minor={line.minor} /> is being checked
        </>
      );
    case 'bank-checking':
      return 'We’re checking your bank details. This usually takes a few minutes.';
    case 'kept':
      return 'Kept for you until you add your bank account.';
    case 'part':
      return (
        <>
          <Money minor={line.minor} /> ready to withdraw
          {line.restAt && `. The rest is ready by ${whenAt(line.restAt)}.`}
        </>
      );
    case 'none-ready':
      return line.at
        ? `Ready to withdraw by ${whenAt(line.at)}`
        : 'Nothing ready to withdraw yet';
    case 'empty':
      return line.withdrawn
        ? 'All withdrawn. Your next tip will be ready here.'
        : 'Your balance is empty. Your next tip will show here.';
    case 'ready':
      return (
        <>
          Ready to withdraw
          {line.todayMinor && (
            <>
              . <Money minor={line.todayMinor} /> came in today
            </>
          )}
        </>
      );
  }
}

/** A notice's words, for the box above and for its row under "For your account". */
export function noticeWords(notice: HomeNotice) {
  if (notice.id === 'dispute' && notice.minor)
    return {
      title: notice.title,
      body: (
        <>
          We’ve held <Money minor={notice.minor} /> until it’s settled.
        </>
      ),
    };
  return {
    title: notice.minor ? (
      <>
        <Money minor={notice.minor} /> {notice.title}
      </>
    ) : (
      notice.title
    ),
    body: notice.body,
  };
}

/** The one notice on Home, the most serious first. */
export function HomeNoticeBox({
  notice,
  onMoney,
}: {
  notice: HomeNotice;
  onMoney: OpenMoney;
}) {
  const words = noticeWords(notice);
  return (
    <div
      className="dr-notice dr-notice--home"
      role={notice.urgent ? 'alert' : undefined}
      data-testid="home-notice"
    >
      <span>
        <b>{words.title}</b>
        {words.body}
      </span>
      {notice.money ? (
        <button
          type="button"
          className="dr-btn dr-btn--black dr-btn--small"
          onClick={(e) =>
            onMoney(notice.money?.follow ?? null, e.currentTarget)
          }
        >
          {notice.action?.label}
        </button>
      ) : (
        notice.action && (
          <Link
            className="dr-btn dr-btn--black dr-btn--small"
            href={notice.action.href}
          >
            {notice.action.label}
          </Link>
        )
      )}
    </div>
  );
}
