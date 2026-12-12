'use client';
import Link from 'next/link';
import { useId, useState, type FormEvent } from 'react';
import {
  GIVING_REPORT_KINDS,
  type GivingOrganisationDetail,
  type GivingReportFormat,
  type GivingReportKind,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  GIVING_PRO_RANGE_DAYS,
  branchesInForce,
  givingMay,
} from '@tipme/domain';
import { Button, StateLine } from '@tipme/ui';
import { givingHref, reportPath } from '@/lib/giving/dashboard-api';
import {
  lagosToday,
  periodDays,
  periodRange,
  type PeriodKind,
} from '@/lib/giving/dashboard-period';
import { dateOf } from '@/lib/lagos-time';
import { apiDownload } from '@/lib/session-client';
import { GivingMoneyPage } from '../money-page';

const COPY = GIVING_COPY.dashboard;
const R = COPY.reports;
const KINDS = ['week', 'month', 'quarter', 'custom'] as const;
const FORMATS: { format: GivingReportFormat; label: string }[] = [
  { format: 'pdf', label: R.pdf },
  { format: 'xlsx', label: R.xlsx },
];

/**
 * Giving Pro's reports (Task 15, spec §6.5): pick a period, then download a report as PDF or
 * Excel. Free sees what Pro adds; a branch admin's reports are their own branch's (the API holds
 * them to it). The settlement report is for the owner, HQ admins and Finance only.
 */
export function GivingReportsView() {
  return (
    <GivingMoneyPage className="giving-reports">
      {(organisation) => <Reports organisation={organisation} />}
    </GivingMoneyPage>
  );
}

function Reports({ organisation }: { organisation: GivingOrganisationDetail }) {
  const id = useId();
  const [today] = useState(() => lagosToday());
  const [kind, setKind] = useState<PeriodKind>('month');
  const [custom, setCustom] = useState(() => periodRange('month', today));
  const [draft, setDraft] = useState(custom);
  const [tooLong, setTooLong] = useState(false);
  const [status, setStatus] = useState('');
  const period = kind === 'custom' ? custom : periodRange(kind, today);
  const pro = organisation.plan === 'pro';
  const allowed = givingMay(organisation.role, 'reports', { ownBranch: true });
  const branchAdmin = organisation.role === 'branch_admin';
  // Contacts in the Excel summary need export, as the CSV does (the API holds to it).
  const exports = givingMay(organisation.role, 'export', { ownBranch: true });
  const settles = ['owner', 'hq_admin', 'finance'].includes(organisation.role);
  const kinds = GIVING_REPORT_KINDS.filter(
    (report) =>
      (report !== 'branch' || branchesInForce(organisation)) &&
      (report !== 'settlement' || settles),
  );

  const showCustom = (event: FormEvent) => {
    event.preventDefault();
    const days = periodDays(draft.from, draft.to);
    if (days === 0) return;
    if (days > GIVING_PRO_RANGE_DAYS) {
      setTooLong(true);
      return;
    }
    setTooLong(false);
    setCustom(draft);
  };
  const download = async (
    report: GivingReportKind,
    format: GivingReportFormat,
  ) => {
    setStatus(R.preparing);
    const result = await apiDownload(
      reportPath(organisation.id, report, format, period),
      `tipme-giving-${report}-${period.from}-to-${period.to}.${format}`,
    );
    setStatus(
      result.ok ? (exports ? R.downloaded : R.downloadedNoContact) : R.failed,
    );
  };

  return (
    <>
      <h1>{R.title}</h1>
      {!allowed ? (
        <p className="tm-hint">{R.noRole}</p>
      ) : !pro ? (
        <div className="giving-reports__pro">
          <p>{R.proOnly}</p>
          {organisation.role === 'owner' && (
            <Link href={`${givingHref.home(organisation.id)}#plan`}>
              {R.proLink}
            </Link>
          )}
        </div>
      ) : (
        <>
          <p className="tm-hint">{branchAdmin ? R.branchLead : R.lead}</p>
          <div className="giving-period">
            <div className="filter-row" role="group" aria-label={COPY.period}>
              {KINDS.map((option) => (
                <Button
                  key={option}
                  variant={kind === option ? 'primary' : 'secondary'}
                  aria-pressed={kind === option}
                  onClick={() => {
                    setTooLong(false);
                    setKind(option);
                  }}
                >
                  {COPY.periods[option]}
                </Button>
              ))}
            </div>
            {kind === 'custom' && (
              <form className="giving-period__custom" onSubmit={showCustom}>
                <div className="tm-field">
                  <label htmlFor={`${id}-from`}>{COPY.from}</label>
                  <input
                    id={`${id}-from`}
                    className="tm-input"
                    type="date"
                    value={draft.from}
                    max={today}
                    onChange={(event) =>
                      setDraft({ ...draft, from: event.target.value })
                    }
                  />
                </div>
                <div className="tm-field">
                  <label htmlFor={`${id}-to`}>{COPY.to}</label>
                  <input
                    id={`${id}-to`}
                    className="tm-input"
                    type="date"
                    value={draft.to}
                    max={today}
                    onChange={(event) =>
                      setDraft({ ...draft, to: event.target.value })
                    }
                  />
                </div>
                <Button type="submit" variant="secondary">
                  {COPY.show}
                </Button>
              </form>
            )}
            {tooLong && <StateLine tone="error">{R.tooLong}</StateLine>}
            <p className="tm-hint giving-period__line" aria-live="polite">
              {dateOf(`${period.from}T12:00:00Z`)} –{' '}
              {dateOf(`${period.to}T12:00:00Z`)}
            </p>
          </div>
          <ul className="giving-reports__list">
            {kinds.map((report) => (
              <li key={report}>
                <h2>{R.kinds[report].title}</h2>
                <p className="tm-hint">{R.kinds[report].hint}</p>
                <div className="giving-reports__actions">
                  {FORMATS.map(({ format, label }) => (
                    <Button
                      key={format}
                      variant="secondary"
                      aria-label={R.downloadLabel(label, R.kinds[report].title)}
                      onClick={() => void download(report, format)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {!branchesInForce(organisation) &&
            givingMay(organisation.role, 'manage_branches_admins') && (
              <p className="tm-hint">{R.branchesOff}</p>
            )}
          <p role="status" className="tm-hint giving-reports__status">
            {status}
          </p>
        </>
      )}
    </>
  );
}
