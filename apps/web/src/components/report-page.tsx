'use client';
import { useId } from 'react';
import type { ProfileReportReason } from '@tipme/contracts';
import { Button, ResultKey, StateLine } from '@tipme/ui';
import { REPORT_REASONS, useReport } from './use-report';

/** "Report this page" (PR-013): a reason from a list, never free text. TipMe reviews it. */
export function ReportPage({ handle }: { handle: string }) {
  const id = useId();
  const { open, setOpen, reason, setReason, done, key, thanks, submit } =
    useReport(handle);
  const failed = key.result?.kind === 'failed';
  if (done)
    return (
      <p
        ref={thanks}
        tabIndex={-1}
        role="status"
        className="tm-hint report-page"
      >
        Thank you. TipMe will review this page.
      </p>
    );
  if (!open)
    return (
      <p className="report-page">
        <Button variant="quiet" onClick={() => setOpen(true)}>
          Report this page
        </Button>
      </p>
    );
  return (
    <form className="settings-form report-page" onSubmit={submit}>
      <div className="tm-field">
        <label htmlFor={`${id}-reason`}>What’s wrong with this page?</label>
        <select
          id={`${id}-reason`}
          className="tm-input"
          value={reason}
          onChange={(e) => setReason(e.target.value as ProfileReportReason)}
        >
          {REPORT_REASONS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </div>
      <p className="tm-hint">
        TipMe reviews every report. We don’t tell the page who reported it.
      </p>
      <StateLine tone="error">
        {failed ? 'We couldn’t send the report. Please try again.' : ''}
      </StateLine>
      <div className="ops-actions">
        <ResultKey type="submit" result={key.result} pending={key.pending}>
          Send report
        </ResultKey>
        <Button variant="quiet" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
