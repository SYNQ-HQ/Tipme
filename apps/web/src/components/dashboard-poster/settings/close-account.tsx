'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { DashboardSummary } from '@tipme/contracts';
import { Card } from '@tipme/ui';
import { DeletePage } from '@/app/dashboard/settings/sections/data';
import { Money } from '@/components/money';
import { closeAccountHold, type CloseAccountHold } from '@/lib/poster-settings';
import { apiFetch } from '@/lib/session-client';
import { NavIcon } from '../nav-icons';
import { PosterSheet } from '../poster-sheet';

/** What the sheet knows about the balance: still reading, or the guard's answer. */
type Read = { state: 'reading' } | { state: 'read'; hold: CloseAccountHold };

/**
 * Close your account (SCREENS.md §8; the reference's data card and close-acct sheet): a red-tinted
 * pill at the bottom of Your data and page, confirmed in a sheet. The sheet reads the balance when
 * it opens: with money in it, "Withdraw ₦X first" and a way to Withdraw; with money still settling,
 * today's words; otherwise today's delete form (DeletePage, unchanged: type DELETE, the server's
 * own refusals). An unread balance shows the form too, and the server still refuses HAS_BALANCE.
 */
export function CloseAccount() {
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState<Read>({ state: 'reading' });
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setRead({ state: 'reading' });
    void apiFetch<DashboardSummary>('/v1/me/dashboard').then((result) => {
      if (!current) return;
      setRead({
        state: 'read',
        hold: closeAccountHold(result.ok ? result.data : null),
      });
    });
    return () => {
      current = false;
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    // Back to the pill that opened it, however the sheet was closed.
    requestAnimationFrame(() => opener.current?.focus());
  };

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
        {!open ? null : read.state === 'reading' ? (
          <p className="dpst-sheet-note" role="status">
            Checking your balance…
          </p>
        ) : read.hold?.kind === 'withdraw' ? (
          <>
            <div className="dpst-hold" role="status">
              <span className="dpst-hold-ic" aria-hidden="true">
                <NavIcon name="withdraw" />
              </span>
              <span className="dpst-hold-txt">
                <b>
                  Withdraw <Money minor={read.hold.minor} /> first
                </b>
                <small>You can’t close an account with money in it.</small>
              </span>
            </div>
            <Link className="dpst-pill dpst-pill-p" href="/dashboard/withdraw">
              Go to Withdraw
            </Link>
          </>
        ) : read.hold?.kind === 'waiting' ? (
          <div className="dpst-hold" role="status">
            <span className="dpst-hold-ic" aria-hidden="true">
              <NavIcon name="clock" />
            </span>
            <span className="dpst-hold-txt">
              <b>Some of your money is still settling</b>
              <small>
                You can’t delete your page while money is still confirming or in
                your balance.
              </small>
            </span>
          </div>
        ) : (
          <div className="dpst-delete">
            <DeletePage />
          </div>
        )}
      </PosterSheet>
    </>
  );
}
