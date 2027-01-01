import {
  reportCount,
  reportMonthName,
  type BusinessPlanName,
  type BusinessReportAnswer,
  type ReportPlace,
  type ShownOrHidden,
} from '@tipme/contracts';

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
