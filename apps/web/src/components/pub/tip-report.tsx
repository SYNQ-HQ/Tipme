'use client';
import {
  createContext,
  use,
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from 'react';
import type { ProfileReportReason } from '@tipme/contracts';
import { REPORT_REASONS, useReport } from '@/components/use-report';
import { PubButton, PubNote } from './pub-parts';

type Report = ReturnType<typeof useReport>;
const Reporting = createContext<Report | null>(null);

/** "Report this page": its link is at the page's foot, its form under the tip form. */
export function TipReporting({
  handle,
  children,
}: {
  handle: string;
  children: ReactNode;
}) {
  const report = useReport(handle);
  return <Reporting value={report}>{children}</Reporting>;
}

export function ReportLink() {
  const report = use(Reporting);
  const link = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const open = report?.open ?? false;
  const done = report?.done ?? false;
  // Cancel takes the form away: focus goes back to the link that opened it.
  useEffect(() => {
    if (wasOpen.current && !open && !done) link.current?.focus();
    wasOpen.current = open;
  }, [open, done]);
  if (!report || report.done) return null;
  return (
    <button
      ref={link}
      type="button"
      aria-expanded={open}
      onClick={() => report.setOpen(true)}
    >
      Report this page
    </button>
  );
}

export function ReportCard() {
  const report = use(Reporting);
  if (!report) return null;
  const { open, done, thanks } = report;
  if (done)
    return (
      <section className="pub-card pub-report">
        <p ref={thanks} tabIndex={-1} role="status">
          Thank you. TipMe will review this page.
        </p>
      </section>
    );
  return open ? <ReportForm report={report} /> : null;
}

function ReportForm({ report }: { report: Report }) {
  const { reason, setReason, setOpen, key, submit } = report;
  const id = useId();
  const select = useRef<HTMLSelectElement>(null);
  // The form opens above the link that was pressed: bring the person to it.
  useEffect(() => select.current?.focus(), []);
  const failed = key.result?.kind === 'failed';
  return (
    <form className="pub-card pub-report" onSubmit={submit}>
      <div className="tm-field">
        <label htmlFor={`${id}-reason`}>What’s wrong with this page?</label>
        <p className="tm-hint" id={`${id}-hint`}>
          TipMe reviews every report. We don’t tell the page who reported it.
        </p>
        <select
          ref={select}
          id={`${id}-reason`}
          className="tm-input"
          aria-describedby={`${id}-hint`}
          value={reason}
          onChange={(event) =>
            setReason(event.target.value as ProfileReportReason)
          }
        >
          {REPORT_REASONS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {failed && (
        <PubNote tone="bad" title="Not sent">
          We couldn’t send the report. Please try again.
        </PubNote>
      )}
      <div className="pub-pair">
        <PubButton kind="go" type="submit" busy={key.pending}>
          {key.pending ? 'Sending' : failed ? 'Try again' : 'Send report'}
        </PubButton>
        <PubButton onClick={() => setOpen(false)}>Cancel</PubButton>
      </div>
    </form>
  );
}
