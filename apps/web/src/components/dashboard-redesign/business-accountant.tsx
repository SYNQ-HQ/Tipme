'use client';
import { useState } from 'react';
import { businessAccountantSchema } from '@tipme/contracts';
import type { Reports } from '@/lib/business/reports-api';
import { accountantRow, nextReportDay } from '@/lib/redesign-reports';
import {
  Field,
  Main,
  Problem,
  Quiet,
  SetRow,
  SetSheet,
} from './settings-parts';

const NOT_SAVED = 'That didn’t save. Please try again.';
const NOT_EMAIL = 'Enter an email, like name@example.com.';

/**
 * The business's accountant (approved on the review board, batch 49, 1 Jan 2027; ADR-0028): one email,
 * which gets each monthly report and nothing else. Owners only.
 */
export function BusinessAccountantRow({
  reports,
  say,
}: {
  reports: Reports;
  say: (words: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SetRow
        {...accountantRow(reports.accountant)}
        onClick={() => setOpen(true)}
      />
      {open && (
        <AccountantSheet
          reports={reports}
          onClose={() => setOpen(false)}
          onDone={(words) => {
            setOpen(false);
            say(words);
          }}
        />
      )}
    </>
  );
}

function AccountantSheet({
  reports: { accountant, newest, saveAccountant },
  onClose,
  onDone,
}: {
  reports: Reports;
  onClose: () => void;
  onDone: (words: string) => void;
}) {
  const [email, setEmail] = useState(accountant?.email ?? '');
  const [busy, setBusy] = useState<'' | 'save' | 'remove'>('');
  const [notEmail, setNotEmail] = useState(false);
  const [problem, setProblem] = useState('');
  const send = async (next: string | null, done: string) => {
    if (busy) return;
    setBusy(next === null ? 'remove' : 'save');
    setProblem('');
    const result = await saveAccountant(next);
    setBusy('');
    if (result.ok) onDone(done);
    else if (result.code === 'VALIDATION_FAILED') setNotEmail(true);
    else setProblem(NOT_SAVED);
  };
  return (
    <SetSheet
      title={accountant ? 'Your accountant' : 'Add your accountant'}
      busy={busy !== ''}
      onClose={onClose}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const read = businessAccountantSchema.safeParse({ email });
          setNotEmail(!read.success);
          if (!read.success) return;
          // Nothing changed, so nobody was added.
          if (read.data.email === accountant?.email) return onClose();
          void send(
            read.data.email,
            `Added. They get the next report on ${nextReportDay(newest)}`,
          );
        }}
      >
        <Field
          label="Their email"
          type="email"
          inputMode="email"
          // Someone else's address: the browser would offer the owner's own.
          autoComplete="off"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setNotEmail(false);
          }}
          error={notEmail ? NOT_EMAIL : undefined}
          hint="They get a link on the 1st and open it with a code sent to this email. They can’t see your dashboard."
        />
        <Problem text={problem} />
        <Main busy={busy === 'save'}>{accountant ? 'Save' : 'Add them'}</Main>
      </form>
      {accountant && (
        <Quiet
          disabled={busy !== ''}
          onClick={() =>
            void send(null, 'Removed. Their links stopped working')
          }
        >
          Remove them
        </Quiet>
      )}
    </SetSheet>
  );
}
