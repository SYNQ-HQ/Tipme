import type { DemoPart } from '../answer';
import recorded from '../data/tips.json';

type Detail = (typeof recorded.details)[keyof typeof recorded.details];
const PAGE = 20;
let hidden = new Set<string>();

const rows = () =>
  recorded.items.map((row) =>
    hidden.has(row.tipId) ? { ...row, hasMessage: false, note: null } : row,
  );

/** Tips: the list with its filters and search, one tip, and hiding or reporting a note. */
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
        const detail = (recorded.details as Record<string, Detail>)[
          match[1] ?? ''
        ];
        return detail
          ? { data: detail }
          : { status: 404, error: { code: 'NOT_FOUND' } };
      },
    ],
    [
      'POST',
      /^\/v1\/me\/tips\/([\w-]+)\/message\/(hide|report)$/,
      ({ match }) => {
        hidden.add(match[1] ?? '');
        return { data: { ok: true } };
      },
    ],
  ],
  reset: () => {
    hidden = new Set();
  },
};
