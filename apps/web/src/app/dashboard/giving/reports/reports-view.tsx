'use client';
import Link from 'next/link';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, StateLine } from '@tipme/ui';
import { givingHref } from '@/lib/giving/dashboard-api';
import { dateOf } from '@/lib/lagos-time';
import { GivingMoneyPage } from '../money-page';
import { FORMATS, KINDS, useGivingReports } from './use-giving-reports';

const COPY = GIVING_COPY.dashboard;
const R = COPY.reports;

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
  // Every period rule, role check and download is the shared hook's (moved out of this file unchanged).
  const {
    id,
    today,
    kind,
    choose,
    draft,
    setDraft,
    tooLong,
    status,
    period,
    pro,
    allowed,
    branchAdmin,
    kinds,
    branchesOffLine,
    showCustom,
    download,
  } = useGivingReports(organisation);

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
                  onClick={() => choose(option)}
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
          {branchesOffLine && <p className="tm-hint">{R.branchesOff}</p>}
          <p role="status" className="tm-hint giving-reports__status">
            {status}
          </p>
        </>
      )}
    </>
  );
}
