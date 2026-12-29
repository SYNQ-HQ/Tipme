'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { DashboardSummary } from '@tipme/contracts';
import { useCloseAccount } from '@/app/dashboard/settings/sections/data';
import { loadBusinessRoles } from '@/lib/business/roles-api';
import {
  CLOSE_ACCOUNT_WORDS,
  closeAccountStage,
  type CloseAccountMoney,
} from '@/lib/poster-settings';
import { apiDownload, apiFetch } from '@/lib/session-client';
import { useStoreCharging } from '@/lib/use-store-charging';
import { Bone, Money } from './parts';
import { Field, Main, Quiet, SetSheet } from './settings-parts';
import { DigitsField } from './withdraw-pin';

/** Your own copy of what TipMe has, and closing the account. */
export function SettingsData({ say }: { say: (words: string) => void }) {
  const [closing, setClosing] = useState(false);
  const [works, setWorks] = useState(false);
  useEffect(() => {
    // Only while businesses are on (the read answers null when they are off).
    void loadBusinessRoles().then((roles) => setWorks(roles !== null));
  }, []);
  return (
    <div className="dr-two">
      <div className="dr-setcol">
        <Download
          title="Your tips"
          words="Date, name, amount, fee, what you kept, and the end of the reference. Notes stay private and are left out."
          path="/v1/me/exports/tips.csv"
          file="tipme-tips"
          say={say}
        />
        {works && (
          <Download
            title="Where you work"
            words="Every business your page joined, what you chose to show, and when you joined and left."
            path="/v1/me/exports/work.csv"
            file="tipme-work"
            say={say}
          />
        )}
      </div>
      <div className="dr-panel">
        <h2>Close your account</h2>
        <p className="dr-soft">
          Withdraw your balance first. Closing removes your page and your
          details. To stop tips for a while, turn your page off in{' '}
          <a className="dr-inline" href="#page">
            My page
          </a>
          .
        </p>
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--full dr-danger"
          onClick={() => setClosing(true)}
        >
          Close my account
        </button>
      </div>
      {closing && <Close onClose={() => setClosing(false)} />}
    </div>
  );
}

function Download({
  title,
  words,
  path,
  file,
  say,
}: {
  title: string;
  words: string;
  path: string;
  file: string;
  say: (words: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const get = async () => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const day = new Date().toISOString().slice(0, 10);
    const result = await apiDownload(path, `${file}-${day}.csv`);
    setBusy(false);
    if (result.ok) say('Downloaded');
    else setProblem('We couldn’t prepare the file. Please try again.');
  };
  return (
    <div className="dr-panel">
      <h2>{title}</h2>
      <p className="dr-soft">{words}</p>
      <p className="dr-problem" role="alert">
        {problem}
      </p>
      <button
        type="button"
        className="dr-btn dr-btn--quiet dr-btn--full"
        aria-busy={busy}
        onClick={() => void get()}
      >
        {busy ? 'Preparing your file…' : 'Download'}
        <span className="sr-only"> {title.toLowerCase()}</span>
      </button>
    </div>
  );
}

/**
 * Closing the account: the balance first, read afresh each time. It fails closed: no form while the
 * balance is unknown, or with money in it.
 */
function Close({ onClose }: { onClose: () => void }) {
  const words = CLOSE_ACCOUNT_WORDS;
  const [read, setRead] = useState<'reading' | 'failed' | CloseAccountMoney>(
    'reading',
  );
  const [round, setRound] = useState(0);
  const {
    confirm,
    setConfirm,
    step,
    code,
    setCode,
    codeInput,
    error,
    note,
    busy,
    remove,
    sendCode,
  } = useCloseAccount(words);
  const charging = useStoreCharging();
  useEffect(() => {
    let current = true;
    void apiFetch<DashboardSummary>('/v1/me/dashboard').then((result) => {
      if (current) setRead(result.ok ? result.data : 'failed');
    });
    return () => {
      current = false;
    };
  }, [round]);
  const stage = closeAccountStage(read);
  if (stage.kind === 'withdraw')
    return (
      <SetSheet title="Withdraw your money first" onClose={onClose}>
        <p className="dr-lead">
          <Money minor={stage.minor} />
        </p>
        <p className="dr-soft">You can’t close an account with money in it.</p>
        <Link
          className="dr-btn dr-btn--black dr-btn--full"
          href="/dashboard/withdraw"
        >
          Go to Withdraw
        </Link>
      </SetSheet>
    );
  if (stage.kind === 'waiting')
    return (
      <SetSheet title="Some money is still settling" onClose={onClose}>
        <p className="dr-soft">{words.refusals.HAS_BALANCE}</p>
        <Main type="button" onClick={onClose}>
          OK
        </Main>
      </SetSheet>
    );
  return (
    <SetSheet title="Close your account?" busy={busy} onClose={onClose}>
      {stage.kind === 'reading' ? (
        <div className="dr-bones" role="status">
          <p className="dr-soft">Checking your balance…</p>
          <Bone height={56} />
        </div>
      ) : stage.kind === 'failed' ? (
        <div role="alert">
          <p className="dr-soft">
            We couldn’t check your balance. Please try again.
          </p>
          <Main
            type="button"
            onClick={() => {
              setRead('reading');
              setRound((n) => n + 1);
            }}
          >
            Try again
          </Main>
        </div>
      ) : (
        <form onSubmit={(event) => void remove(event)} noValidate>
          <p className="dr-soft">{words.body}</p>
          {charging && <p className="dr-lead">{charging}</p>}
          {step === 'word' ? (
            <Field
              label={words.label}
              autoComplete="off"
              autoCapitalize="characters"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              error={error}
            />
          ) : (
            <>
              <p className="dr-soft">{words.codeNote}</p>
              <DigitsField
                label="6-digit code"
                length={6}
                value={code}
                onChange={setCode}
                problem={error}
                inputRef={codeInput}
              />
            </>
          )}
          <Main busy={busy}>{words.submit}</Main>
          {step === 'code' && (
            <Quiet disabled={busy} onClick={() => void sendCode()}>
              New code
            </Quiet>
          )}
          <p className="dr-fine" role="status">
            {note}
          </p>
          <Quiet disabled={busy} onClick={onClose}>
            Keep my account
          </Quiet>
        </form>
      )}
    </SetSheet>
  );
}
