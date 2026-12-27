'use client';
import { useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { useGivingReports } from '@/app/dashboard/giving/reports/use-giving-reports';
import { useOnline } from '@/components/use-online';
import { givenRange } from '@/lib/redesign-giving-given';
import { REPORT_WORDS, reportDates } from '@/lib/redesign-giving-running';
import { Problem } from './settings-parts';
import { useLagosToday } from './use-lagos-today';

const R = GIVING_COPY.dashboard.reports;
const LENGTHS = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['quarter', '3 months'],
  ['custom', 'Dates'],
] as const;
const FILES = [
  ['pdf', 'PDF'],
  ['xlsx', 'Excel'],
] as const;

/**
 * Giving as PDF or Excel, to print or keep (batch 10, approved 27 Dec 2026). Who may have which, the
 * dates and the files are today's; "3 months" is the last three, as in Given.
 */
export function GivingReports({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const online = useOnline();
  const today = useLagosToday();
  const reports = useGivingReports(organisation, { today, range: givenRange });
  const { id, kind, draft, setDraft, tooLong, period, status } = reports;
  const dates = reportDates(period);
  /** The dates the last file was for: over other dates, only a failure is said, with its own. */
  const [askedFor, setAskedFor] = useState('');

  if (!reports.allowed)
    return <p className="dr-panel dr-soft dr-rep__none">{R.noRole}</p>;
  if (!reports.pro)
    return (
      <section className="dr-panel dr-rep__none">
        <h2>Reports come with Giving Pro</h2>
        <p className="dr-soft">
          Print or save your giving as PDF or Excel, for your records and
          meetings. You can still download your gifts from Gifts.
        </p>
        {organisation.role === 'owner' ? (
          <div className="dr-acts">
            <a className="dr-btn dr-btn--purple" href="#plan">
              See Giving Pro
            </a>
          </div>
        ) : (
          <p className="dr-soft">
            <b>Only the owner can get Giving Pro.</b>
          </p>
        )}
      </section>
    );

  const busy = status === R.preparing;
  const failed = status === R.failed;
  const day = (name: 'from' | 'to', label: string) => (
    <p>
      <label className="dr-field" htmlFor={`${id}-${name}`}>
        {label}
      </label>
      <input
        id={`${id}-${name}`}
        className="dr-input"
        type="date"
        required
        max={today}
        min={name === 'to' ? draft.from : undefined}
        aria-describedby={`${id}-problem`}
        value={draft[name]}
        onChange={(event) => setDraft({ ...draft, [name]: event.target.value })}
      />
    </p>
  );
  return (
    <div className="dr-given dr-rep">
      <div className="dr-seg dr-seg--ground" role="group" aria-label="How long">
        {LENGTHS.map(([option, words]) => (
          <button
            key={option}
            type="button"
            aria-pressed={kind === option}
            onClick={() => reports.choose(option)}
          >
            {words}
          </button>
        ))}
      </div>
      {kind === 'custom' && (
        <form
          className="dr-panel dr-given__dates"
          onSubmit={reports.showCustom}
        >
          {day('from', 'From')}
          {day('to', 'To')}
          <button type="submit" className="dr-btn dr-btn--purple">
            Use these
          </button>
          <Problem
            id={`${id}-problem`}
            text={tooLong ? 'Choose up to three years at a time.' : ''}
          />
        </form>
      )}
      <section className="dr-panel dr-setlist">
        <h2>{dates}</h2>
        {reports.branchAdmin && (
          <p className="dr-soft">Only the branch you look after.</p>
        )}
        {reports.kinds.map((report) => {
          const { title, small } = REPORT_WORDS[report];
          return (
            <div key={report} className="dr-row dr-row--told">
              <span className="dr-row__words">
                <b>{title}</b>
                <small>{small}</small>
              </span>
              <span className="dr-rep__files">
                {FILES.map(([format, words]) => (
                  <button
                    key={format}
                    type="button"
                    className="dr-btn dr-btn--quiet dr-btn--small"
                    aria-label={`Download ${words}, ${title}`}
                    disabled={!online}
                    // Not `disabled`: the keyboard would lose its place.
                    aria-disabled={busy || undefined}
                    onClick={() => {
                      if (busy) return;
                      setAskedFor(dates);
                      void reports.download(report, format);
                    }}
                  >
                    {words}
                  </button>
                ))}
              </span>
            </div>
          );
        })}
        <p className="dr-hint dr-rep__said" role="status">
          {busy
            ? R.preparing
            : status && !failed && askedFor === dates
              ? 'Downloaded.'
              : ''}
        </p>
        <Problem
          text={
            !failed
              ? ''
              : askedFor === dates
                ? R.failed
                : `We couldn’t prepare the report for ${askedFor}. Please try again.`
          }
        />
      </section>
      <p className="dr-give__under dr-rep__under">
        Only gifts that were paid.{' '}
        {organisation.role === 'viewer'
          ? 'Your reports don’t show how to reach people.'
          : 'A name or email is there only if the person chose to share it.'}
      </p>
      {reports.branchesOffLine && (
        <p className="dr-give__under dr-rep__under">
          Turn on “People choose a branch” in Branches to get a report for each
          one.
        </p>
      )}
    </div>
  );
}
