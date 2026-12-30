import { barsOfGiven, stretchName, stretchOf } from '~/giving/stretch';

// One week, month, three months or some dates of a church's gifts, as the iPhone's Given shows it.
const TODAY = '2026-12-24';
const days = (from: string, to: string, given: Record<string, string> = {}) => {
  const all: { day: string; totalMinor: string }[] = [];
  for (let at = Date.parse(from); at <= Date.parse(to); at += 86_400_000) {
    const day = new Date(at).toISOString().slice(0, 10);
    all.push({ day, totalMinor: given[day] ?? '0' });
  }
  return all;
};

describe('the stretch', () => {
  test('now is up to today; one before it is whole', () => {
    expect(stretchOf('week', 0, TODAY)).toEqual({
      from: '2026-12-21',
      to: TODAY,
    });
    expect(stretchOf('week', 1, TODAY)).toEqual({
      from: '2026-12-14',
      to: '2026-12-20',
    });
    expect(stretchOf('month', 0, TODAY)).toEqual({
      from: '2026-12-01',
      to: TODAY,
    });
    expect(stretchOf('month', 10, TODAY)).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(stretchOf('month', 12, TODAY).from).toBe('2025-12-01');
  });
  test('three months before the last three end the day those start, less one', () => {
    const now = stretchOf('quarter', 0, TODAY);
    expect(now).toEqual({ from: '2026-09-25', to: TODAY });
    expect(stretchOf('quarter', 1, TODAY)).toEqual({
      from: '2026-06-25',
      to: '2026-09-24',
    });
  });
  test('its name, with the year only when it isn’t this one', () => {
    const name = (kind: 'week' | 'month' | 'quarter', back: number) =>
      stretchName(kind, back, stretchOf(kind, back, TODAY), TODAY);
    expect(name('week', 0)).toBe('This week');
    expect(name('week', 1)).toBe('14 to 20 December');
    expect(name('month', 0)).toBe('December');
    expect(name('month', 1)).toBe('November');
    expect(name('month', 12)).toBe('December 2025');
    expect(name('quarter', 0)).toBe('Last 3 months');
    expect(
      stretchName('custom', 0, { from: '2026-12-02', to: '2026-12-02' }, TODAY),
    ).toBe('2 December');
  });
});

describe('its bars', () => {
  test('a week has its seven days, those to come too', () => {
    const { by, bars } = barsOfGiven(
      'week',
      days('2026-12-21', TODAY, { '2026-12-22': '500000' }),
    );
    expect(by).toBe('week');
    expect(bars.map((bar) => bar.label).join('')).toBe('MTWTFSS');
    expect(bars[1]).toMatchObject({
      name: 'Tuesday',
      minor: '500000',
      scale: 1,
      best: true,
    });
    expect(bars[6]).toMatchObject({ name: 'Sunday', minor: '0' });
  });
  test('a month has its weeks from Monday, the last to its own end', () => {
    const { bars } = barsOfGiven(
      'month',
      days('2026-12-01', TODAY, {
        '2026-12-01': '100',
        '2026-12-06': '200',
        '2026-12-24': '900',
      }),
    );
    expect(bars.map((bar) => bar.label)).toEqual([
      '1–6',
      '7–13',
      '14–20',
      '21–27',
    ]);
    expect(bars[0]!.minor).toBe('300');
    expect(bars[3]).toMatchObject({ name: '21 to 27 December', best: true });
    expect(
      barsOfGiven('month', days('2026-11-01', '2026-11-30')).bars.map(
        (bar) => bar.label,
      ),
    ).toEqual(['1', '2–8', '9–15', '16–22', '23–29', '30']);
  });
  test('some dates: days, then weeks, then months, as they grow', () => {
    const few = barsOfGiven('custom', days('2026-12-20', '2026-12-23'));
    expect(few.bars.map((bar) => bar.label)).toEqual(['20', '21', '22', '23']);
    expect(few.bars[0]!.name).toBe('20 December');
    const weeks = barsOfGiven('custom', days('2026-11-28', '2026-12-10'));
    expect(weeks.bars.map((bar) => bar.name)).toEqual([
      '28 to 29 November',
      '30 November to 6 December',
      '7 to 10 December',
    ]);
    const months = barsOfGiven('quarter', days('2026-09-25', TODAY));
    expect(months.by).toBe('year');
    expect(months.bars.map((bar) => bar.label)).toEqual([
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ]);
  });
  test('nothing given has no tallest', () => {
    const { bars } = barsOfGiven('month', days('2026-12-01', TODAY));
    expect(bars.some((bar) => bar.best)).toBe(false);
  });
});
