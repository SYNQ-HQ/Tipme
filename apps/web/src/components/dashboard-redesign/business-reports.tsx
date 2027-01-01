'use client';
import { useState } from 'react';
import {
  BUSINESS_NOTE_TAGS,
  amountChange,
  busiestWords,
  countChange,
  missingWords,
  reportBeforeName,
  reportCount,
  reportFileName,
  reportMonthName,
  reportName,
  thanBefore,
  type BusinessDetail,
  type BusinessReport,
  type ReportPeriod,
  type ReportPlace,
} from '@tipme/contracts';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { downloadReport, type Reports } from '@/lib/business/reports-api';
import {
  HOW_BUSY,
  monthDay,
  reportStaff,
  reportTips,
  staffHidden,
} from '@/lib/redesign-reports';
import { BusinessAccountantRow } from './business-accountant';
import { Bone, Money, Sentence } from './parts';
import { Switch } from './settings-parts';

// Business Pro's reports (approved on the review board, batch 49, 1 Jan 2027).

const PERIODS: { id: ReportPeriod; name: string }[] = [
  { id: 'month', name: 'Month' },
  { id: 'quarter', name: '3 months' },
  { id: 'year', name: 'Year' },
];

export function BusinessReports({
  business,
  reports,
  say,
}: {
  business: BusinessDetail;
  reports: Reports;
  say: (words: string) => void;
}) {
  const { answer, query } = reports;
  if (business.plan !== 'pro') return <Locked />;
  if (answer && !answer.report)
    return (
      <section className="dr-card">
        <p className="dr-lead">
          Your first report comes on{' '}
          {monthDay(answer.first.on).replace(' ', '\u00a0')}
        </p>
        <p className="dr-quiet">
          It covers {reportMonthName(answer.first.month)}.
        </p>
      </section>
    );
  return (
    <div className="dr-setcol">
      <div className="dr-seg dr-report__how" role="group" aria-label="How long">
        {PERIODS.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={query.period === id}
            onClick={() => reports.ask({ period: id })}
          >
            {name}
          </button>
        ))}
      </div>
      {answer === undefined ? (
        <section className="dr-card">
          <div role="status" className="dr-bones">
            <span className="sr-only">Loading your report</span>
            <Bone height={30} width="60%" />
            <Bone height={56} />
            <Bone height={44} />
            <Bone height={44} />
          </div>
        </section>
      ) : answer === null ? (
        <section className="dr-card" role="alert">
          <p className="dr-lead">This report didn’t load.</p>
          <div className="dr-acts">
            <button
              type="button"
              className="dr-btn dr-btn--white dr-btn--small"
              onClick={reports.retry}
            >
              Try again
            </button>
          </div>
        </section>
      ) : (
        answer.report && (
          <Report
            business={business}
            report={answer.report}
            reports={reports}
            say={say}
          />
        )
      )}
      {reports.emailMe !== null && (
        <section className="dr-panel dr-setlist" aria-label="Every month">
          <h2>Every month</h2>
          <Switch
            title="Email me when it’s ready"
            on={reports.emailMe}
            onChange={(on) =>
              void reports.saveEmailMe(on).then((saved) => {
                if (!saved) say('That didn’t save. Please try again.');
              })
            }
          />
          <BusinessAccountantRow reports={reports} say={say} />
        </section>
      )}
    </div>
  );
}

function Report({
  business,
  report,
  reports,
  say,
}: {
  business: BusinessDetail;
  report: BusinessReport;
  reports: Reports;
  say: (words: string) => void;
}) {
  const [saving, setSaving] = useState<'pdf' | 'xlsx' | null>(null);
  const { query, ask } = reports;
  const step = (month: string | null) =>
    month && ask({ period: query.period, month });
  const save = (kind: 'pdf' | 'xlsx') => {
    if (saving) return;
    setSaving(kind);
    void downloadReport(
      business.id,
      query,
      kind,
      reportFileName(business.name, report, kind),
    ).then((result) => {
      setSaving(null);
      say(
        result.ok
          ? kind === 'pdf'
            ? 'Report saved'
            : 'Spreadsheet saved'
          : 'That didn’t download. Please try again.',
      );
    });
  };
  const { amount } = report;
  const none = 'n' in report.tips && report.tips.n === 0;
  const tips = reportTips(report.tips);
  const than =
    thanBefore(amountChange(amount, report.amountBefore), report) ??
    thanBefore(countChange(report.tips, report.tipsBefore), report);
  const note = none ? null : missingWords(amount);
  const staff = reportStaff(report.places);
  const hidden = staffHidden(report.places);
  const before = report.before && reportBeforeName(report.before);
  return (
    <>
      <section className="dr-card" aria-label={reportName(report)}>
        <div className="dr-stepper dr-biz__stepper">
          <button
            type="button"
            className="dps-icon"
            aria-label="Earlier"
            aria-disabled={!report.older || undefined}
            onClick={() => step(report.older)}
          >
            <NavIcon name="chev" />
          </button>
          <h2 aria-live="polite">{reportName(report)}</h2>
          <button
            type="button"
            className="dps-icon"
            aria-label="Later"
            aria-disabled={!report.newer || undefined}
            onClick={() => step(report.newer)}
          >
            <NavIcon name="chev" />
          </button>
        </div>
        {'totalMinor' in amount ? (
          <>
            <p className="dr-quiet">
              {report.shared ? 'After TipMe’s fee' : 'Your staff kept'}
            </p>
            <p className="dr-biz__big dr-report__big">
              <Money minor={amount.totalMinor} />
            </p>
            <p className="dr-quiet">
              {tips}
              {than && (
                <>
                  . <Sentence text={than} />
                </>
              )}
            </p>
          </>
        ) : (
          <p className="dr-biz__total">{tips}</p>
        )}
        {note && <p className="dr-quiet">{note}</p>}
        <div className="dr-acts dr-report__files">
          <button
            type="button"
            className="dr-btn dr-btn--white dr-btn--small"
            aria-busy={saving === 'pdf'}
            onClick={() => save('pdf')}
          >
            <NavIcon name="down" />
            Download report
          </button>
          <button
            type="button"
            className="dr-btn dr-btn--small"
            aria-busy={saving === 'xlsx'}
            onClick={() => save('xlsx')}
          >
            Spreadsheet
          </button>
        </div>
      </section>
      {report.places.length > 1 && !none && (
        <section className="dr-card" aria-label="Places">
          <div className="dr-card__top">
            <h2>Places</h2>
          </div>
          <Places places={report.places} before={report} />
        </section>
      )}
      {report.busiest && (
        <section className="dr-card" aria-label="Busiest">
          <div className="dr-card__top">
            <h2>Busiest</h2>
          </div>
          <p className="dr-lead">{busiestWords(report.busiest)}</p>
          {report.grid && <Grid grid={report.grid} />}
        </section>
      )}
      {report.praised.length > 0 && (
        <section className="dr-card" aria-label="What customers praised">
          <div className="dr-card__top">
            <h2>What customers praised</h2>
          </div>
          <dl className="dr-report__said">
            {report.praised.map(({ tag, n }) => (
              <div key={tag}>
                <dt>
                  {BUSINESS_NOTE_TAGS.find(({ id }) => id === tag)?.label ??
                    tag}
                </dt>
                <dd>{reportCount(n)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {(staff.length > 0 || hidden) && !none && (
        <section className="dr-card" aria-label="Tips for each person">
          <div className="dr-card__top">
            <h2>Tips for each person</h2>
          </div>
          {hidden && <p className="dr-quiet">{hidden}</p>}
          {staff.length > 0 && (
            <table className="dr-report__staff">
              <thead>
                <tr>
                  <th scope="col">Staff</th>
                  <th scope="col">
                    {report.period === 'month'
                      ? reportMonthName(report.to)
                      : 'Now'}
                  </th>
                  {before && <th scope="col">{before}</th>}
                </tr>
              </thead>
              <tbody>
                {staff.map((person) => (
                  <tr key={person.id}>
                    <th scope="row">
                      {person.name}
                      {person.place && <small>{person.place}</small>}
                    </th>
                    <td>{person.now}</td>
                    {before && <td>{person.before ?? '–'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </>
  );
}

/** Each place's share of the busiest one's tips, as a bar; words say the same. */
function Places({
  places,
  before,
}: {
  places: Pick<
    ReportPlace,
    'locationId' | 'name' | 'tips' | 'before' | 'amount'
  >[];
  before: Pick<BusinessReport, 'before'>;
}) {
  const counts = places.map(({ tips }) => ('n' in tips ? tips.n : 0));
  const most = Math.max(1, ...counts);
  return (
    <ul className="dr-report__places">
      {places.map((place, i) => {
        const than = thanBefore(countChange(place.tips, place.before), before);
        return (
          <li key={place.locationId}>
            <p>
              <b>{place.name}</b>
              {'totalMinor' in place.amount && (
                <b>
                  <Money minor={place.amount.totalMinor} />
                </b>
              )}
            </p>
            <i aria-hidden="true">
              <i style={{ width: `${(counts[i]! / most) * 100}%` }} />
            </i>
            <p className="dr-quiet">
              <span>{reportTips(place.tips)}</span>
              {than && <span>{than}</span>}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PARTS = ['Morning', 'Lunch', 'Afternoon', 'Night'];

const Grid = ({ grid }: { grid: number[][] }) => (
  <table className="dr-report__grid">
    <caption className="sr-only">How busy each part of the week was</caption>
    <thead>
      <tr>
        <td />
        {PARTS.map((part) => (
          <th key={part} scope="col">
            <span>{part}</span>
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {grid.map((day, i) => (
        <tr key={DAYS[i]}>
          <th scope="row">{DAYS[i]}</th>
          {day.map((level, k) => (
            <td key={PARTS[k]}>
              <i data-level={level}>
                <span className="sr-only">{HOW_BUSY[level]}</span>
              </i>
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);

const example = (
  name: string,
  n: number,
  before: number,
  totalMinor: string,
) => ({
  locationId: name,
  name,
  tips: { n },
  before: { n: before },
  amount: { totalMinor, missing: null },
});
// Made up, and said to be: no real business's figures.
const EXAMPLE = [
  example('Yaba', 118, 101, '28740000'),
  example('Ikeja', 64, 71, '17190000'),
];

/** On Free: what Business Pro's reports are, and an example. */
const Locked = () => (
  <div className="dr-setcol">
    <section className="dr-card">
      <p className="dr-lead">See how each month went</p>
      <p className="dr-quiet">
        Tips at every place, your busiest hours and what customers praise, ready
        on the 1st.
      </p>
      <div className="dr-acts">
        <a className="dr-btn dr-btn--white dr-btn--small" href="#plan">
          See Business Pro
        </a>
      </div>
    </section>
    <section className="dr-card dr-report__example" aria-label="An example">
      <p className="dr-quiet">An example</p>
      <Places
        places={EXAMPLE}
        before={{ before: { from: '2026-10', to: '2026-10' } }}
      />
    </section>
  </div>
);
