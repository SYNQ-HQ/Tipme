import {
  WEEK_DAYS,
  WELCOME_LIMIT,
  hoursLine,
  type BusinessLook,
  type BusinessPlanName,
  type DayHours,
  type WeekHours,
} from '@tipme/contracts';

// Words and rules for Business Pro's customers' page in the dashboard (board batch 49, approved
// 1 Jan 2027; ADR-0029). Pure, so unit tested. What may be kept is the API's to decide.

/** Under Customers' page in the list a phone opens. */
export const lookHub = (plan: BusinessPlanName | undefined): string =>
  plan === 'pro' ? 'Cover, colour, welcome' : 'With Business Pro';

/** Open to change; kept from Business Pro but not shown to customers; or never made. */
export function lookState(
  plan: BusinessPlanName | undefined,
  look: BusinessLook,
): 'open' | 'ended' | 'locked' {
  if (plan === 'pro') return 'open';
  return look.colour ||
    look.welcome ||
    look.coverPath ||
    look.places.some((place) => place.photoPath || place.hours)
    ? 'ended'
    : 'locked';
}

export const welcomeCount = (text: string): string =>
  `${Array.from(text).length} of ${WELCOME_LIMIT}`;

export interface DayRow {
  name: string;
  /** Monday is 0. */
  days: readonly number[];
  hours: DayHours | null;
}
const STRETCHES = [
  { name: 'Monday to Thursday', days: [0, 1, 2, 3] },
  { name: 'Friday and Saturday', days: [4, 5] },
  { name: 'Sunday', days: [6] },
];
const EACH = WEEK_DAYS.map((name, day) => ({ name, days: [day] }));
export const CLOSED_WEEK: WeekHours = WEEK_DAYS.map(() => null);

/** Whether days that are usually set together differ. */
export const splitsDays = (week: WeekHours | null): boolean =>
  week !== null &&
  STRETCHES.some(({ days }) =>
    days.some(
      (day) =>
        week[day]?.open !== week[days[0]!]?.open ||
        week[day]?.close !== week[days[0]!]?.close,
    ),
  );

export const dayRows = (week: WeekHours, each: boolean): DayRow[] =>
  (each ? EACH : STRETCHES).map((row) => ({
    ...row,
    hours: week[row.days[0]!] ?? null,
  }));

export const setRow = (
  week: WeekHours,
  { days }: Pick<DayRow, 'days'>,
  hours: DayHours | null,
): WeekHours => week.map((was, day) => (days.includes(day) ? hours : was));

/** What a closed day opens with: the place's own first hours, so most days need one tap. */
export const addedHours = (week: WeekHours): DayHours =>
  week.find((day) => day !== null) ?? { open: '09:00', close: '22:00' };

export const timesMissing = (week: WeekHours): boolean =>
  week.some((day) => day !== null && (!day.open || !day.close));

/** Under a place's name. */
export const placeNow = ({
  hours,
  photoPath,
}: Pick<BusinessLook['places'][number], 'hours' | 'photoPath'>): string =>
  hoursLine(hours) ?? (photoPath ? 'Add its hours' : 'Add a photo and hours');

export function lookProblem(code: string): string {
  switch (code) {
    case 'VALIDATION_FAILED':
      return 'Links, emails and phone numbers can’t go here.';
    case 'BUSINESS_PRO_REQUIRED':
      return 'Renew Business Pro to change this.';
    default:
      return 'That didn’t save. Please try again.';
  }
}
