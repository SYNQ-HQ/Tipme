'use client';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  reportFileName,
  reportName,
  type AccountantView,
} from '@tipme/contracts';
import { CodeField } from '@/components/account/code-field';
import {
  openReportLink,
  readReportLink,
  saveReportMonth,
  sendReportCode,
} from '@/lib/business/report-link-api';
import { possessive } from '@/lib/oauth/scope-words';
import { accountantProblem, reportTips } from '@/lib/redesign-reports';
import { JoinCard } from './join-card';
import { PubButton, PubSkeleton } from './pub-parts';

type Seen = AccountantView | 'gone' | 'failed' | null;

/**
 * What a business's accountant opens from the monthly email (approved on the review board, batch 49, 1
 * Jan 2027): whose reports, a code sent to their own email, then the months. Nothing else of the
 * business is here. A link that was taken away, or never was one, says only that it stopped working.
 */
export function ReportLink({ link }: { link: string }) {
  const id = useId();
  const [seen, setSeen] = useState<Seen>(null);
  const [step, setStep] = useState<'ask' | 'code'>('ask');
  const [code, setCode] = useState('');
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const read = useCallback(async () => {
    const result = await readReportLink(link);
    const next = result.ok
      ? result.data
      : result.status === 404
        ? 'gone'
        : 'failed';
    setSeen(next);
    return next;
  }, [link]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- set only once the answer is back
    void read();
  }, [read]);
  // Each new screen starts in its field, or is said.
  const open =
    seen !== null && typeof seen === 'object' && seen.months !== null;
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) (field.current ?? heading.current)?.focus();
  }, [step, open]);

  const refused = (result: {
    status: number;
    code: string;
    retryAfterSeconds?: number;
  }) => {
    if (result.status === 404) setSeen('gone');
    else setProblem(accountantProblem(result));
  };
  const send = async () => {
    if (busy) return;
    setBusy('send');
    setProblem('');
    const result = await sendReportCode(link);
    setBusy('');
    moved.current = true;
    if (!result.ok) return refused(result);
    setAgain(step === 'code');
    setCode('');
    setStep('code');
    field.current?.focus();
  };
  const tryCode = async () => {
    if (busy) return;
    if (code.length !== 6)
      return setProblem('Enter the 6-digit code from the email.');
    setBusy('open');
    setProblem('');
    const result = await openReportLink(link, code);
    if (result.ok) {
      moved.current = true;
      const next = await read();
      // Open, but the list didn't come: the code is used up, so only reading again helps.
      if (typeof next === 'object') setStep('ask');
      setCode('');
    } else refused(result);
    setBusy('');
  };
  const save = async (month: string, business: string) => {
    if (busy) return;
    setBusy(month);
    setProblem('');
    const result = await saveReportMonth(
      link,
      month,
      reportFileName(business, { from: month, to: month }, 'pdf'),
    );
    // Not found is the 12 hours being over, or the link gone: reading again shows which.
    if (!result.ok) {
      if (result.status === 404) await read();
      else setProblem('That didn’t download. Please try again.');
    }
    setBusy('');
  };

  if (seen === null)
    return (
      <JoinCard>
        <PubSkeleton label="Loading the reports" />
      </JoinCard>
    );
  if (seen === 'gone')
    return (
      <JoinCard>
        <div role="status">
          <h1>This link has stopped working</h1>
          <p className="pub-lede">Ask the business to add you again.</p>
        </div>
      </JoinCard>
    );
  if (seen === 'failed')
    return (
      <JoinCard>
        <div className="pub-form">
          <div role="alert">
            <h1>This page didn’t load</h1>
            <p className="pub-lede">Check your connection and try again.</p>
          </div>
          <PubButton
            kind="go"
            onClick={() => {
              setSeen(null);
              void read();
            }}
          >
            Try again
          </PubButton>
        </div>
      </JoinCard>
    );

  if (seen.months)
    return (
      <JoinCard>
        <h1 ref={heading} tabIndex={-1}>
          {seen.business}
        </h1>
        <p className="pub-lede">
          {seen.months.length
            ? 'Monthly reports from TipMe.'
            : 'The first monthly report comes on the 1st.'}
        </p>
        {seen.months.length > 0 && (
          <ul className="pub-months">
            {seen.months.map(({ month, tips }) => {
              const name = reportName({
                period: 'month',
                from: month,
                to: month,
                soFar: false,
              });
              return (
                <li key={month}>
                  <button
                    type="button"
                    aria-busy={busy === month || undefined}
                    onClick={() => void save(month, seen.business)}
                  >
                    <span>
                      {name}
                      <small>{reportTips(tips)}</small>
                    </span>
                    <em>{busy === month ? 'Opening' : 'Open'}</em>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="tm-field-error" role="alert">
          {problem}
        </p>
      </JoinCard>
    );

  if (step === 'ask')
    return (
      <JoinCard>
        <div className="pub-form">
          <div>
            <h1 ref={heading} tabIndex={-1}>
              See {possessive(seen.business)} reports
            </h1>
            <p className="pub-lede">We’ll send a code to {seen.email}.</p>
          </div>
          {problem && (
            <p className="tm-field-error" role="alert">
              {problem}
            </p>
          )}
          <PubButton
            kind="go"
            busy={busy === 'send'}
            onClick={() => void send()}
          >
            {busy === 'send' ? 'Sending' : 'Send the code'}
          </PubButton>
        </div>
      </JoinCard>
    );
  return (
    <JoinCard>
      <form
        className="pub-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void tryCode();
        }}
      >
        <div>
          <h1 ref={heading} tabIndex={-1}>
            Check your email
          </h1>
          <p className="pub-lede" role="status">
            {again
              ? `A new code is on its way to ${seen.email}.`
              : `Enter the 6 digits we sent to ${seen.email}.`}
          </p>
        </div>
        <CodeField
          id={`${id}-code`}
          ref={field}
          label="6-digit code"
          value={code}
          onChange={(digits) => {
            setCode(digits);
            setProblem('');
          }}
          error={problem || undefined}
        />
        <PubButton kind="go" type="submit" busy={busy === 'open'}>
          {busy === 'open' ? 'Opening' : 'Open the reports'}
        </PubButton>
        <PubButton busy={busy === 'send'} onClick={() => void send()}>
          {busy === 'send' ? 'Sending' : 'Send a new code'}
        </PubButton>
      </form>
    </JoinCard>
  );
}
