import type { GivingAuditRow } from '@tipme/contracts';
import { logStretches } from '~/giving/log-days';

const row = (at: string, more: Partial<GivingAuditRow> = {}) =>
  ({
    id: at,
    action: 'plan.change',
    at,
    actor: 'Halima Yusuf',
    you: false,
    subjectId: null,
    ...more,
  }) as GivingAuditRow;

test('today by its time, this month under its name, and the rest as earlier', () => {
  const said = logStretches(
    [
      row('2026-12-24T13:10:00.000Z'),
      row('2026-12-21T09:15:00.000Z', { you: true }),
      row('2026-11-02T08:05:00.000Z'),
      row('2025-10-12T10:00:00.000Z', { actor: null }),
    ],
    '2026-12-24',
  );
  expect(
    said.map(({ title, rows }) => [title, ...rows.map((one) => one.small)]),
  ).toEqual([
    ['Today', 'Halima Yusuf, 14:10'],
    ['December', 'You, 21 December'],
    ['Earlier', 'Halima Yusuf, 2 November', 'TipMe, 12 October 2025'],
  ]);
});
test('the day is Lagos’s, not the server’s', () => {
  const [first] = logStretches([row('2026-12-23T23:30:00.000Z')], '2026-12-24');
  expect(first!.title).toBe('Today');
});
