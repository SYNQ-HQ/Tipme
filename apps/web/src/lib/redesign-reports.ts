import {
  monthAfter,
  reportCount,
  reportMonthName,
  type BusinessAccountant,
  type BusinessPlanName,
  type BusinessReportAnswer,
  type ReportPlace,
  type ShownOrHidden,
} from '@tipme/contracts';
import { codeRequestRefusal, type CodeRefusal } from './email-code-words.ts';

// Words for Business Pro's reports on the screen (board batch 49, approved 1 Jan 2027). Pure, so unit
// tested. What may be said at all is the API's to decide; what the files say too is in contracts.

/** "182 tips", "Fewer than 3 tips". */
export const reportTips = (shown: ShownOrHidden): string =>
  !('n' in shown)
    ? 'hidden' in shown
      ? 'Hidden'
      : 'Fewer than 3 tips'
    : shown.n === 0
      ? 'No tips'
      : `${reportCount(shown.n)} tips`;

/** "1 January", from YYYY-MM-DD. */
export const monthDay = (date: string): string =>
  `${Number(date.slice(8, 10))} ${reportMonthName(date.slice(0, 7))}`;

/** Under Reports in the list a phone opens. `answer` is for the newest month; null until read. */
export function reportHub({
  plan,
  answer,
}: {
  plan: BusinessPlanName | undefined;
  answer: BusinessReportAnswer | null;
}): string {
  if (plan !== 'pro') return 'With Business Pro';
  if (!answer) return '';
  return answer.report
    ? `${reportMonthName(answer.report.to)} is ready`
    : `First one on ${monthDay(answer.first.on)}`;
}

/** When an accountant added now gets their first report. `newest` is the newest month's; null until read. */
export const nextReportDay = (
  newest:
    { report: { to: string } } | { report: null; first: { on: string } } | null,
): string =>
  !newest
    ? 'the 1st'
    : monthDay(
        newest.report
          ? `${monthAfter(newest.report.to, 2)}-01`
          : newest.first.on,
      );

/** The row that opens the accountant's sheet. */
export const accountantRow = (
  accountant: BusinessAccountant | null,
): { title: string; now: string } =>
  accountant
    ? {
        title: 'Your accountant',
        now: `${accountant.email}${accountant.stopped ? '. They turned the emails off' : ''}`,
      }
    : {
        title: 'Add your accountant',
        now: 'They get each report, and nothing else',
      };

/** What an accountant reads when their code, or asking for one, didn't work. */
export function accountantProblem(refusal: CodeRefusal): string {
  switch (refusal.code) {
    case 'CODE_INVALID':
    case 'CODE_EXPIRED':
      return 'That code isn’t right or has expired. Check it, or get a new one.';
    case 'RATE_LIMITED':
      return 'Too many tries from your network. Wait a few minutes, then try again.';
  }
  return (
    codeRequestRefusal(refusal) ?? 'That didn’t go through. Please try again.'
  );
}

/** How busy a part of the week was: the grid's five shades, in words. */
export const HOW_BUSY = [
  'few tips or none',
  'quiet',
  'steady',
  'busy',
  'busiest',
] as const;

const cell = (shown: ShownOrHidden): string =>
  'n' in shown
    ? reportCount(shown.n)
    : 'hidden' in shown
      ? 'Hidden'
      : 'Under 3';
const rank = (shown: ShownOrHidden): number =>
  'n' in shown ? shown.n : 'hidden' in shown ? -1 : 0;

/** Everyone at every place, most tips first. The place is said only where two share a name. */
export function reportStaff(
  places: Pick<ReportPlace, 'locationId' | 'name' | 'people'>[],
) {
  const all = places.flatMap((place) =>
    place.people.map((person) => ({ person, place: place.name })),
  );
  const names = all.map(({ person }) => person.shownName);
  return all
    .sort((a, b) => rank(b.person.tips) - rank(a.person.tips))
    .map(({ person, place }) => ({
      id: person.memberId,
      name: person.shownName,
      place:
        names.filter((name) => name === person.shownName).length > 1
          ? place
          : null,
      now: cell(person.tips),
      before: person.before && cell(person.before),
    }));
}

/** Why some staff aren't listed; null when everyone is. */
export function staffHidden(
  places: Pick<ReportPlace, 'name' | 'peopleHidden'>[],
): string | null {
  const hidden = places.filter((place) => place.peopleHidden);
  if (hidden.length === 0) return null;
  const [where, what] =
    places.length === 1
      ? ['', 'the total shows']
      : hidden.length === 1
        ? [` at ${hidden[0]!.name}`, 'its total shows']
        : [` at ${hidden.length} places`, 'their totals show'];
  return `So few people were tipped${where} that only ${what}, to keep their tips private.`;
}
