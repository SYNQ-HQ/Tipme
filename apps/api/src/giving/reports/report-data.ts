import { GIVING_COPY } from '@tipme/contracts/copy';
import type { GivingReport, GivingReportGift } from '@tipme/database';

// TipMe Giving, Task 15 (spec §6.5): what a report says, as tables. The PDF and the Excel file both
// read these (ruling G-R18), so the two formats never disagree. Built only from a GivingReport,
// which has no email field; the Excel transactions sheet adds the shared emails it is handed.
// The settlement report (slice 3b) adds the period's money lines, the opening and closing Pending and one row
// per withdrawal, all read from `report.settlement`.

const F = GIVING_COPY.dashboard.reports.file;
const D = GIVING_COPY.dashboard;

/** Integer kobo, kept exact; each format writes it its own way. */
export interface MoneyCell {
  minor: string;
}
export type ReportCell = string | number | MoneyCell;

export interface ReportColumn {
  label: string;
  /** Amounts in naira: a number in Excel (so it adds up), a written amount in the PDF. */
  money?: boolean;
}

export interface ReportTable {
  /** The Excel sheet's name and the PDF section's heading. */
  name: string;
  columns: ReportColumn[];
  rows: ReportCell[][];
}

export const isMoney = (cell: ReportCell): cell is MoneyCell =>
  typeof cell === 'object';

const money = (minor: string): MoneyCell => ({ minor });

/** "5,000.00" from integer kobo, with no floating point. */
export function nairaText(minor: string): string {
  const kobo = BigInt(minor);
  const sign = kobo < 0n ? '-' : '';
  const abs = kobo < 0n ? -kobo : kobo;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${whole}.${String(abs % 100n).padStart(2, '0')}`;
}

/** Naira as a spreadsheet number. Exact: an integer under 2^53 divided by 100 prints as itself. */
export const nairaNumber = (minor: string): number =>
  Number(BigInt(minor)) / 100;

const DAY_WORDS = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const MADE_WORDS = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Africa/Lagos',
});

/** A Lagos calendar day ("2026-11-01") written out: "1 November 2026". */
const dayWords = (day: string) =>
  DAY_WORDS.format(new Date(`${day}T12:00:00Z`));

/** A whole percentage of the total, rounded half up; "0%" when nothing was given. */
function share(part: string, whole: string): string {
  const total = BigInt(whole);
  if (total === 0n) return D.share('0');
  return D.share(String((BigInt(part) * 200n + total) / (2n * total)));
}

/** The stat tiles at the top of the PDF, and the line under them. */
export function reportStats(report: GivingReport): {
  stats: [string, string][];
  note: string;
} {
  const naira = (minor: string) => `₦${nairaText(minor)}`;
  const settlement = report.settlement;
  if (report.kind === 'settlement' && settlement)
    return {
      stats: [
        [F.settlement.given, naira(settlement.givenMinor)],
        [F.settlement.giftFees, naira(settlement.giftFeesMinor)],
        [F.settlement.withdrawalFees, naira(settlement.withdrawalFeesMinor)],
        [F.settlement.paidOut, naira(settlement.paidOutMinor)],
      ],
      note: F.settlement.note,
    };
  return {
    stats: [
      [F.total, naira(report.totalMinor)],
      [F.count, String(report.count)],
      [F.average, naira(report.averageMinor)],
    ],
    note: F.confirmedOnly,
  };
}

/** The settlement report's tables: the period's money, Pending at its start and end, the withdrawals. */
function settlementTables(report: GivingReport): ReportTable[] {
  const s = report.settlement;
  if (!s) return [];
  const S = F.settlement;
  const summary: ReportTable = {
    name: F.sheets.summary,
    columns: [{ label: F.columns.what }, { label: F.columns.value }],
    rows: [
      [reportTitle(report), ''],
      ...reportFacts(report),
      [S.given, money(s.givenMinor)],
      [S.giftFees, money(s.giftFeesMinor)],
      [S.withdrawalFees, money(s.withdrawalFeesMinor)],
      [S.paidOut, money(s.paidOutMinor)],
      [S.note, ''],
    ],
  };
  const pending: ReportTable = {
    name: S.pendingTitle,
    columns: [
      { label: F.columns.what },
      { label: S.opening, money: true },
      { label: S.closing, money: true },
    ],
    rows: [
      [S.held, money(s.openingPending.heldMinor), money(s.pending.heldMinor)],
      [
        S.inAccount,
        money(s.openingPending.inAccountMinor),
        money(s.pending.inAccountMinor),
      ],
      [
        S.inWithdrawal,
        money(s.openingPending.inWithdrawalMinor),
        money(s.pending.inWithdrawalMinor),
      ],
    ],
  };
  const withdrawals: ReportTable = {
    name: F.sheets.withdrawals,
    columns: [
      { label: F.columns.reference },
      { label: F.columns.asked },
      { label: F.columns.paid },
      { label: F.columns.amount, money: true },
      { label: F.columns.fee, money: true },
      { label: F.columns.status },
    ],
    rows: s.withdrawals.map((row) => [
      row.reference,
      row.asked,
      row.paid ?? '',
      money(row.amountMinor),
      money(row.feeMinor),
      S.status[row.status],
    ]),
  };
  if (s.withdrawalsLimited)
    withdrawals.rows.push([S.limited(String(s.withdrawals.length))]);
  return [summary, pending, withdrawals];
}

const howWords = (gift: GivingReportGift) =>
  [gift.method ? D.methods[gift.method] : null, D.sources[gift.source]]
    .filter(Boolean)
    .join(', ');

/** The report's title: "Giving summary", "Category report" or "Branch report". */
export const reportTitle = (report: Pick<GivingReport, 'kind'>) =>
  GIVING_COPY.dashboard.reports.kinds[report.kind].title;

/** Who, which period and when: the lines at the top of every report. */
export function reportFacts(report: GivingReport): [string, string][] {
  return [
    [F.organisation, report.organisationName],
    ...(report.branchName
      ? ([[F.branch, report.branchName]] as [string, string][])
      : []),
    [F.period, F.periodWords(dayWords(report.from), dayWords(report.to))],
    [F.made, F.madeWords(MADE_WORDS.format(new Date(report.generatedAt)))],
  ];
}

/**
 * The report's tables. Every kind starts with the summary (who, when, totals); then the category
 * or branch breakdown; the giving summary adds every breakdown and its transactions. `contacts`
 * (gift id → shared email) only for the Excel summary: without it there is no contact column.
 */
export function givingReportTables(
  report: GivingReport,
  contacts?: ReadonlyMap<string, string>,
): ReportTable[] {
  if (report.kind === 'settlement') return settlementTables(report);
  const tables: ReportTable[] = [
    {
      name: F.sheets.summary,
      columns: [{ label: F.columns.what }, { label: F.columns.value }],
      rows: [
        [reportTitle(report), ''],
        ...reportFacts(report),
        [F.total, money(report.totalMinor)],
        [F.count, report.count],
        [F.average, money(report.averageMinor)],
        [F.confirmedOnly, ''],
      ],
    },
  ];
  const categories: ReportTable = {
    name: F.sheets.category,
    columns: [
      { label: F.columns.category },
      { label: F.columns.gifts },
      { label: F.columns.amount, money: true },
      { label: F.columns.share },
    ],
    rows: report.byCategory.map((line) => [
      line.name,
      line.count,
      money(line.totalMinor),
      share(line.totalMinor, report.totalMinor),
    ]),
  };
  const branches: ReportTable | null = report.byBranch
    ? {
        name: F.sheets.branch,
        columns: [
          { label: F.columns.branch },
          { label: F.columns.gifts },
          { label: F.columns.amount, money: true },
          { label: F.columns.share },
        ],
        rows: report.byBranch.map((line) => [
          line.name,
          line.count,
          money(line.totalMinor),
          share(line.totalMinor, report.totalMinor),
        ]),
      }
    : null;
  if (report.kind === 'category') return [...tables, categories];
  if (report.kind === 'branch')
    return branches ? [...tables, branches] : tables;

  const tally = (label: string, t: { count: number; totalMinor: string }) => [
    label,
    t.count,
    money(t.totalMinor),
  ];
  const how: ReportTable = {
    name: F.sheets.how,
    columns: [
      { label: F.columns.way },
      { label: F.columns.gifts },
      { label: F.columns.amount, money: true },
    ],
    rows: [
      tally(D.sources.qr, report.bySource.qr),
      tally(D.sources.link, report.bySource.link),
      tally(D.methods.card, report.byMethod.card),
      tally(D.methods.bank_transfer, report.byMethod.bank_transfer),
    ],
  };
  const withContact = contacts !== undefined;
  const transactions: ReportTable = {
    name: F.sheets.transactions,
    columns: [
      { label: F.columns.time },
      { label: F.columns.reference },
      { label: F.columns.category },
      { label: F.columns.branch },
      { label: F.columns.amount, money: true },
      { label: F.columns.how },
      { label: F.columns.name },
      ...(withContact ? [{ label: F.columns.contact }] : []),
    ],
    rows: report.gifts.map((gift) => [
      gift.time,
      gift.reference,
      gift.category,
      gift.branch ?? '',
      money(gift.amountMinor),
      howWords(gift),
      // The name only when the giver gave it; the email only when shared (§8).
      gift.name ?? '',
      ...(withContact ? [contacts.get(gift.giftId) ?? ''] : []),
    ]),
  };
  if (report.giftsLimited)
    transactions.rows.push([F.limited(String(report.gifts.length))]);
  return [
    ...tables,
    categories,
    ...(branches ? [branches] : []),
    how,
    transactions,
  ];
}

/**
 * The tables as Excel sheets: a header row, then the rows. Money columns hold naira as numbers;
 * an amount in a text column (the summary's totals) is written out with the naira sign.
 */
export function givingReportSheets(
  report: GivingReport,
  contacts?: ReadonlyMap<string, string>,
): { name: string; rows: (string | number)[][] }[] {
  return givingReportTables(report, contacts).map((table) => ({
    name: table.name,
    rows: [
      table.columns.map((column) =>
        column.money ? `${column.label} (₦)` : column.label,
      ),
      ...table.rows.map((row) =>
        row.map((cell, index) =>
          isMoney(cell)
            ? table.columns[index]?.money
              ? nairaNumber(cell.minor)
              : `₦${nairaText(cell.minor)}`
            : cell,
        ),
      ),
    ],
  }));
}
