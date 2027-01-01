import {
  MIN_GROUP,
  amountLabel,
  missingWords,
  reportBeforeName,
  reportCount,
  reportMonthName,
  reportName,
  type BusinessReport,
  type ReportAmount,
  type ReportPlace,
  type ShownOrHidden,
} from '@tipme/contracts';
import type { XlsxSheet } from '../../giving/reports/xlsx.js';

// What a business's report says as a file (board batch 49): the words of the PDF, and the
// spreadsheet. Every number comes from `BusinessReport`, where it is already decided what may be said.

/** "November", "September to November", "2026 so far", "2026". */
export const reportSpanName = (report: BusinessReport): string =>
  report.period === 'year'
    ? reportName(report)
    : report.from === report.to
      ? reportMonthName(report.to)
      : `${reportMonthName(report.from)} to ${reportMonthName(report.to)}`;

export const reportTitle = (report: BusinessReport): string =>
  report.period === 'quarter'
    ? `Your tips, ${reportSpanName(report)}`
    : `Your tips in ${reportSpanName(report)}`;

/** "Yaba in November", "Yaba, September to November". */
export const placeTitle = (
  place: ReportPlace,
  report: BusinessReport,
): string =>
  report.period === 'quarter'
    ? `${place.name}, ${reportSpanName(report)}`
    : `${place.name} in ${reportSpanName(report)}`;

export const countWords = (shown: ShownOrHidden): string =>
  'n' in shown
    ? reportCount(shown.n)
    : 'fewerThan' in shown
      ? 'Fewer than 3'
      : 'Not shown';

const DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const countOf = (shown: ShownOrHidden | null): number | null =>
  shown && 'n' in shown ? shown.n : null;

/** Up to three things worth a look. A count nobody may see is never compared or added. */
export function lookAt(
  report: BusinessReport,
): { title: string; text: string }[] {
  const found: { title: string; text: string }[] = [];
  const places = report.places;
  const changed = places.map((place) => {
    const now = countOf(place.tips);
    const before = countOf(place.before);
    return {
      place,
      by: now === null || before === null ? null : now - before,
    };
  });
  const known = changed.flatMap(({ place, by }) =>
    by === null ? [] : [{ place, by }],
  );
  if (report.before && places.length > 1) {
    const than = reportBeforeName(report.before);
    const grew = known.reduce<(typeof known)[number] | null>(
      (best, one) => (one.by > (best?.by ?? MIN_GROUP - 1) ? one : best),
      null,
    );
    const fell = known.reduce<(typeof known)[number] | null>(
      (best, one) => (one.by < (best?.by ?? 1 - MIN_GROUP) ? one : best),
      null,
    );
    if (grew)
      found.push({
        title: `${grew.place.name} grew`,
        text: `${reportCount(grew.by)} more tips than ${than}.`,
      });
    if (fell) {
      const only =
        known.length === places.length &&
        known.filter(({ by }) => by < 0).length === 1;
      found.push({
        title: `${fell.place.name} slipped`,
        text: `${reportCount(-fell.by)} fewer tips than ${than}.${only ? ' It’s the only place that fell.' : ''}`,
      });
    }
  }
  // The two days in a row that bring most, where they bring at least two in five.
  const most = [...places].sort(
    (a, b) => (countOf(b.tips) ?? 0) - (countOf(a.tips) ?? 0),
  )[0];
  const all = most ? countOf(most.tips) : null;
  if (most && all) {
    let best: { day: number; tips: number } | null = null;
    for (let day = 0; day < 6; day += 1) {
      const [a, b] = [countOf(most.byDay[day]!), countOf(most.byDay[day + 1]!)];
      if (a && b && a + b > (best?.tips ?? 0)) best = { day, tips: a + b };
    }
    if (best && best.tips * 5 >= all * 2) {
      const [a, b] = [DAYS[best.day]!, DAYS[best.day + 1]!];
      found.push({
        title: `${best.day >= 4 ? 'Weekends' : `${a}s and ${b}s`} in ${most.name}`,
        text: `${a} and ${b} brought ${reportCount(best.tips)} of its ${reportCount(all)} tips.`,
      });
    }
  }
  return found;
}

/** A count as a number where there is one, for a cell. */
const cell = (shown: ShownOrHidden): string | number =>
  'n' in shown ? shown.n : countWords(shown);
const nairaNumber = (minor: string) => Number(BigInt(minor)) / 100;
const amountCell = (amount: ReportAmount): string | number =>
  'totalMinor' in amount ? nairaNumber(amount.totalMinor) : 'Not shown';

/** The spreadsheet: totals, places, days (added up as the week page does, never one tip), people. */
export function reportSheets(
  report: BusinessReport,
  businessName: string,
): XlsxSheet[] {
  const kept = `${amountLabel(report)} (₦)`;
  const than = report.before ? [reportBeforeName(report.before)] : [];
  const note = missingWords(report.amount);
  return [
    {
      name: 'Summary',
      rows: [
        ['Business', businessName],
        ['Report', reportName(report)],
        ['Tips', cell(report.tips)],
        [kept, amountCell(report.amount)],
        ...(note ? [['About the amount', note]] : []),
      ],
    },
    {
      name: 'Places',
      rows: [
        ['Place', 'Tips', ...than, kept],
        ...report.places.map((place) => [
          place.name,
          cell(place.tips),
          ...(report.before ? [place.before ? cell(place.before) : 0] : []),
          amountCell(place.amount),
        ]),
      ],
    },
    ...(report.days.length > 0
      ? [
          {
            name: 'Days',
            rows: [
              ['From', 'To', 'Tips', kept],
              ...report.days.map((days) => [
                days.from,
                days.to,
                days.tips,
                nairaNumber(days.totalMinor),
              ]),
            ],
          },
        ]
      : []),
    {
      name: 'Staff',
      rows: [
        ['Place', 'Staff', 'Tips', ...than],
        ...report.places.flatMap((place) =>
          place.people.map((person) => [
            place.name,
            person.shownName,
            cell(person.tips),
            ...(report.before ? [person.before ? cell(person.before) : 0] : []),
          ]),
        ),
      ],
    },
  ];
}
