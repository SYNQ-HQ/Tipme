import type {
  EarningsFigures,
  EarningsPeriod,
  EarningsPeriodView,
  EarningsTrend,
  MonthlyRecapData,
  WeeklyReportData,
} from '@tipme/contracts';
import { isoWeekRange } from '@/lib/iso-week';
import { chartBars, monthWeeks } from '@/lib/poster-reports';
import type { DemoPart } from '../answer';
import {
  arrivedDetail,
  arrivedNetMinor,
  arrivedRow,
  forgetArrival,
  hasArrived,
} from '../arriving';
import me from '../data/me.json';
import recorded from '../data/tips.json';
import { later, weekOf, weeksSince } from '../dates';

type Detail = (typeof recorded.details)[keyof typeof recorded.details];
const PAGE = 20;
const DAY = 86_400_000;
let hidden = new Map<string, 'hide' | 'report'>();

/** Something that happens now, dated as the recorded answers are: the demo moves every date on by whole weeks. */
export const onRecord = (at: string | number | Date) =>
  new Date(
    new Date(at).getTime() - weeksSince(new Date()) * 7 * DAY,
  ).toISOString();

const rows = () => {
  const came = arrivedRow();
  const all = [
    ...(came ? [{ ...came, at: onRecord(came.at) }] : []),
    ...recorded.items,
  ];
  return all.map((row) =>
    hidden.has(row.tipId) ? { ...row, hasMessage: false, note: null } : row,
  );
};

/* ---------- Earnings, counted from the same tips ---------- */

// Months and years are the calendar's, so tips are counted by the days people see them on, moved on by the
// weeks since. The days answered are put back (`back`), for the demo moves every date it answers.
const dayOf = (at: string | number | Date) =>
  // Lagos is an hour ahead of UTC, all year.
  new Date(new Date(at).getTime() + 3_600_000).toISOString().slice(0, 10);
const back = (day: string) => onRecord(day).slice(0, 10);
const move = (day: string, days: number) =>
  new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);
const weekday = (day: string) => (new Date(day).getUTCDay() + 6) % 7;
const paidRows = () =>
  rows()
    .filter((row) => row.state === 'paid')
    .map((row) => ({ ...row, day: dayOf(later(row.at)) }));
const paidIn = (from: string, to: string) =>
  paidRows().filter((row) => row.day >= from && row.day <= to);
/** The first day with a tip: nothing is offered from before it. */
const firstDay = () => paidRows().at(-1)?.day ?? '';
const spanOf = (period: EarningsPeriod, day: string): [string, string] => {
  if (period === 'week') {
    const monday = move(day, -weekday(day));
    return [monday, move(monday, 6)];
  }
  if (period === 'year')
    return [`${day.slice(0, 4)}-01-01`, `${day.slice(0, 4)}-12-31`];
  const first = `${day.slice(0, 7)}-01`;
  return [first, move(`${move(first, 31).slice(0, 7)}-01`, -1)];
};
const earned = (from: string, to: string) => {
  const mine = paidIn(from, to);
  const net = mine.reduce((sum, row) => sum + BigInt(row.netMinor), 0n);
  return {
    days: mine.map((row) => weekday(row.day)),
    net,
    total: {
      from: back(from),
      to: back(to),
      netMinor: String(net),
      tips: mine.length,
      averageMinor: mine.length ? String(net / BigInt(mine.length)) : null,
    },
  };
};
function periodAt(period: EarningsPeriod, at: string | null) {
  const today = dayOf(new Date());
  const [from, end] = spanOf(period, at ?? today);
  const complete = end < today;
  const mine = earned(from, complete ? end : today);
  const [before, beforeEnd] = spanOf(period, move(from, -1));
  const same = move(before, (Date.parse(today) - Date.parse(from)) / DAY);
  const last = earned(before, complete || same > beforeEnd ? beforeEnd : same);
  return {
    currency: 'NGN',
    period,
    complete,
    ...mine.total,
    previous: last.total,
    changePct: last.net
      ? Number(((mine.net - last.net) * 100n) / last.net)
      : null,
    byWeekday: [0, 1, 2, 3, 4, 5, 6].map(
      (day) => mine.days.filter((one) => one === day).length,
    ),
    bestDay: null,
    repeatSupporters: 0,
    notes: [],
    hasEarlier: from > firstDay(),
  } satisfies EarningsPeriodView;
}
/** The chart's points, oldest first: this week, month or year and those before it. */
function trendOf(unit: EarningsPeriod): EarningsTrend {
  const points: EarningsTrend['points'] = [];
  const today = dayOf(new Date());
  let day = today;
  while (
    unit === 'year'
      ? day.slice(0, 4) >= firstDay().slice(0, 4)
      : points.length < 12
  ) {
    const [from, to] = spanOf(unit, day);
    const { netMinor, tips } = earned(from, to).total;
    points.unshift({ from: back(from), netMinor, tips, complete: to < today });
    day = move(from, -1);
  }
  return { currency: 'NGN', unit, points };
}

/* ---------- Looking back: finished weeks and months, from the same tips ---------- */

const NOT_FOUND = { status: 404, error: { code: 'NOT_FOUND' } };
const over = (last: string) => last < dayOf(new Date()) && last >= firstDay();

function weekReport(week: string): WeeklyReportData | null {
  const range = isoWeekRange(week);
  if (!range) return null;
  const from = dayOf(range.start);
  const to = move(from, 6);
  if (!over(to)) return null;
  const mine = paidIn(from, to);
  const { net, total } = earned(from, to);
  const last = earned(move(from, -7), move(from, -1)).net;
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => move(from, i));
  const best = chartBars(
    days.map((label) => ({ label, minor: earned(label, label).net })),
  ).find((day) => day.best);
  const often = mine
    .map((row) => row.supporterLabel)
    .find(
      (who) =>
        who && rows().filter((row) => row.supporterLabel === who).length > 1,
    );
  return {
    week: weekOf(Date.parse(back(from))),
    totalNetMinor: total.netMinor,
    tipCount: total.tips,
    changePct: last ? Number(((net - last) * 100n) / last) : null,
    notesCount: mine.filter((row) => row.hasMessage).length,
    bestDay: best ? { date: back(best.label), netMinor: best.minor } : null,
    topSupporterLabel: often ?? null,
    moments: [],
  };
}

function monthRecap(month: string): MonthlyRecapData | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [from, to] = spanOf('month', `${month}-01`);
  if (!over(to)) return null;
  const mine = paidIn(from, to);
  const { total } = earned(from, to);
  const { weeks } = monthWeeks(
    month,
    mine.map((row) => ({ ...row, at: later(row.at) })),
  );
  const most = Math.max(...weeks.map((week) => week.count));
  const best = most > 0 && weeks.find((week) => week.count === most);
  return {
    month,
    tipCount: total.tips,
    totalNetMinor: total.netMinor,
    averageMinor: total.averageMinor,
    previousNetMinor: earned(...spanOf('month', move(from, -1))).total.netMinor,
    bestWeek: best
      ? { from: back(best.from), to: back(best.to), tips: best.count }
      : null,
    bestDay: null,
    notes: mine.filter((row) => row.hasMessage).length,
  };
}
/** The month that has just ended. */
const lastMonth = () =>
  move(spanOf('month', dayOf(new Date()))[0], -1).slice(0, 7);

/** What the figures under the chart say, for the whole time too: that is what a Free account sees. */
function figuresOf(unit: EarningsFigures['unit']): EarningsFigures {
  const { data } =
    me[`/v1/me/earnings/figures?unit=${unit === 'all' ? 'year' : unit}`];
  const came = hasArrived();
  const kept = arrivedNetMinor();
  const gross = BigInt(data.grossMinor) + (came ? 500_000n : 0n);
  const tips = data.tips + (came ? 1 : 0);
  const best = trendOf('month').points.reduce((most, point) =>
    BigInt(point.netMinor) > BigInt(most.netMinor) ? point : most,
  );
  return {
    ...data,
    unit,
    currency: 'NGN',
    tips,
    netMinor: plus(data.netMinor, kept),
    grossMinor: String(gross),
    feesMinor: String(gross - BigInt(data.netMinor) - kept),
    averageGrossMinor: String(gross / BigInt(tips)),
    sources: data.sources.map((source) =>
      source.kind === 'page'
        ? {
            ...source,
            netMinor: plus(source.netMinor, kept),
            tips: source.tips + (came ? 1 : 0),
          }
        : source,
    ) as EarningsFigures['sources'],
    best: unit === 'all' ? best : null,
    proKept: {
      ...data.proKept,
      ...(unit === 'all'
        ? { basis: 'free', counted: tips, amountMinor: String(gross / 50n) }
        : { basis: 'pro' }),
    },
  };
}

const plus = (minor: string, more: bigint) => String(BigInt(minor) + more);
/** A total with the tip that has just come in. */
const grown = <T extends { netMinor: string; tips: number }>(total: T): T => ({
  ...total,
  netMinor: plus(total.netMinor, arrivedNetMinor()),
  tips: total.tips + (hasArrived() ? 1 : 0),
});

/** Tips: the list with its filters and search, one tip, hiding or reporting a note, and what they come to. */
export const tips: DemoPart = {
  routes: [
    [
      'GET',
      /^\/v1\/me\/tips$/,
      ({ query }) => {
        const words = (query.get('q') ?? '').toLowerCase();
        const status = query.get('status');
        const found = rows().filter(
          (row) =>
            (!status || status === 'all' || row.state === status) &&
            (query.get('note') !== 'with' || row.hasMessage) &&
            (query.get('who') !== 'anonymous' || !row.supporterLabel) &&
            (!words ||
              `${row.supporterLabel ?? ''} ${row.note ?? ''}`
                .toLowerCase()
                .includes(words)),
        );
        const from = Number(query.get('cursor') ?? 0);
        const limit = Number(query.get('limit') ?? PAGE);
        const nextCursor =
          found.length > from + limit ? String(from + limit) : null;
        return { data: { items: found.slice(from, from + limit), nextCursor } };
      },
    ],
    [
      'GET',
      /^\/v1\/me\/tips\/([\w-]+)$/,
      ({ match }) => {
        const id = match[1] ?? '';
        const came = arrivedDetail();
        const detail =
          came?.tipId === id
            ? { ...came, at: onRecord(came.at) }
            : (recorded.details as Record<string, Detail>)[id];
        if (!detail) return NOT_FOUND;
        const gone = hidden.get(id);
        return {
          data: gone
            ? {
                ...detail,
                message: null,
                messageHidden: true,
                messageReported: gone === 'report',
              }
            : detail,
        };
      },
    ],
    [
      'POST',
      /^\/v1\/me\/tips\/([\w-]+)\/message\/(hide|report)$/,
      ({ match }) => {
        hidden.set(match[1] ?? '', match[2] === 'report' ? 'report' : 'hide');
        return { data: { ok: true } };
      },
    ],
    [
      'GET',
      /^\/v1\/me\/tip-totals$/,
      () => {
        const { data } = me['/v1/me/tip-totals'];
        const came = hasArrived() ? 1 : 0;
        const more = (total: { count: number; keptMinor: string }) => ({
          count: total.count + came,
          keptMinor: plus(total.keptMinor, arrivedNetMinor()),
        });
        return {
          data: {
            ...data,
            receivedNetMinor: plus(data.receivedNetMinor, arrivedNetMinor()),
            paidTipCount: data.paidTipCount + came,
            allCount: data.allCount + came,
            withNoteCount: rows().filter((row) => row.hasMessage).length,
            today: more(data.today),
            thisWeek: more(data.thisWeek),
          },
        };
      },
    ],
    [
      'GET',
      /^\/v1\/me\/earnings$/,
      () => {
        const { data } = me['/v1/me/earnings'];
        return {
          data: {
            ...data,
            thisWeek: grown(data.thisWeek),
            thisMonth: grown(data.thisMonth),
            thisYear: grown(data.thisYear),
            allTime: grown(data.allTime),
          },
        };
      },
    ],
    [
      'GET',
      /^\/v1\/me\/earnings\/figures$/,
      ({ query }) => ({
        data: figuresOf(query.get('unit') as EarningsFigures['unit']),
      }),
    ],
    [
      'GET',
      /^\/v1\/me\/reports\/([\w-]+)$/,
      ({ match }) => {
        const data = weekReport(match[1] ?? '');
        return data ? { data } : NOT_FOUND;
      },
    ],
    [
      'GET',
      /^\/v1\/me\/recaps$/,
      () => {
        const recap = monthRecap(lastMonth());
        const createdAt = onRecord(new Date());
        return {
          data: recap
            ? [{ month: recap.month, tipCount: recap.tipCount, createdAt }]
            : [],
        };
      },
    ],
    [
      'GET',
      /^\/v1\/me\/recaps\/([\w-]+)$/,
      ({ match }) => {
        const data = monthRecap(match[1] ?? '');
        return data ? { data } : NOT_FOUND;
      },
    ],
    [
      'GET',
      /^\/v1\/me\/earnings\/trend$/,
      ({ query }) => ({
        data: trendOf(query.get('unit') as EarningsPeriod),
      }),
    ],
    [
      'GET',
      /^\/v1\/me\/earnings\/period$/,
      ({ query }) => {
        const period = query.get('period') as EarningsPeriod;
        const at = query.get('at');
        return at || hasArrived() || weeksSince(new Date()) > 0
          ? { data: periodAt(period, at) }
          : me[`/v1/me/earnings/period?period=${period}`];
      },
    ],
  ],
  reset: () => {
    hidden = new Map();
    forgetArrival();
  },
};
