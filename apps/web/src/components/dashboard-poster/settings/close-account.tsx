'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { DashboardSummary } from '@tipme/contracts';
import { Card } from '@tipme/ui';
import { DeletePage } from '@/app/dashboard/settings/sections/data';
import { Money } from '@/components/money';
import {
  CLOSE_ACCOUNT_WORDS,
  closeAccountStage,
  type CloseAccountMoney,
} from '@/lib/poster-settings';
import { apiFetch } from '@/lib/session-client';
import { NavIcon } from '../nav-icons';
import { PosterSheet } from '../poster-sheet';

/** What the sheet knows about the balance: still reading, unreadable, or the balance itself. */
type Read = 'reading' | 'failed' | CloseAccountMoney;

/**
 * Close your account (SCREENS.md §8; the reference's data card and close-acct sheet): a red-tinted
 * pill at the bottom of Your data and page, confirmed in a sheet. The sheet reads the balance when
 * it opens: with money in it, "Withdraw ₦X first" and a way to Withdraw; with money still settling,
 * today's words; otherwise today's form (DeletePage) in the poster's words, "close" throughout
 * (owner, 13 Dec: closing keeps tip records and erases the person's details, so it is a close):
 * type CLOSE, the server's own refusals. It fails closed (review M-1): while the balance is read, or when it can't be, there
 * is no form, only a way to try again. Each opening reads afresh; closing forgets the last answer.
 */
export function CloseAccount() {
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState<Read>('reading');
  const [round, setRound] = useState(0);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    let current = true;
    void apiFetch<DashboardSummary>('/v1/me/dashboard').then((result) => {
      if (current) setRead(result.ok ? result.data : 'failed');
    });
    return () => {
      current = false;
    };
  }, [open, round]);

  const again = () => {
    setRead('reading');
    setRound((n) => n + 1);
  };

  const close = () => {
    setOpen(false);
    // The next opening starts from "Checking", never from this answer.
    setRead('reading');
    // Back to the pill that opened it, however the sheet was closed.
    requestAnimationFrame(() => opener.current?.focus());
  };

  const stage = closeAccountStage(read);
  return (
    <>
      <Card className="settings-section dpst-danger">
        <h3>Close your account</h3>
        <p className="tm-hint">
          Withdraw your balance first. Closing removes your page and your
          details.
        </p>
        <div>
          <button
            ref={opener}
            type="button"
            className="dpst-pill dpst-pill-danger"
            onClick={() => setOpen(true)}
          >
            Close my account
          </button>
        </div>
      </Card>
      <PosterSheet
        open={open}
        onClose={close}
        title="Close your account?"
        className="dpst-sheet"
      >
        {!open ? null : stage.kind === 'reading' ? (
          <p className="dpst-sheet-note" role="status">
            Checking your balance…
          </p>
        ) : stage.kind === 'failed' ? (
          <>
            <p className="dpst-sheet-note" role="alert">
              We couldn’t check your balance. Please try again.
            </p>
            <button type="button" className="dpst-pill" onClick={again}>
              Try again
            </button>
          </>
        ) : stage.kind === 'withdraw' ? (
          <>
            <div className="dpst-hold" role="status">
              <span className="dpst-hold-ic" aria-hidden="true">
                <NavIcon name="withdraw" />
              </span>
              <span className="dpst-hold-txt">
                <b>
                  Withdraw <Money minor={stage.minor} /> first
                </b>
                <small>You can’t close an account with money in it.</small>
              </span>
            </div>
            <Link className="dpst-pill dpst-pill-p" href="/dashboard/withdraw">
              Go to Withdraw
            </Link>
          </>
        ) : stage.kind === 'waiting' ? (
          <div className="dpst-hold" role="status">
            <span className="dpst-hold-ic" aria-hidden="true">
              <NavIcon name="clock" />
            </span>
            <span className="dpst-hold-txt">
              <b>Some of your money is still settling</b>
              <small>{CLOSE_ACCOUNT_WORDS.refusals.HAS_BALANCE}</small>
            </span>
          </div>
        ) : (
          <div className="dpst-delete">
            <DeletePage words={CLOSE_ACCOUNT_WORDS} />
          </div>
        )}
      </PosterSheet>
    </>
  );
}
