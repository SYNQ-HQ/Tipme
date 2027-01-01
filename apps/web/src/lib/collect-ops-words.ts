// You collect staff screens (Task 15): their words, in one place. Staff copy; no imports, so the
// words can be tested alone.

export const TRANSFER_STATUS_WORDS: Record<string, string> = {
  waiting: 'Waiting',
  ready: 'Ready to send',
  sent: 'Sent, answer due',
  unknown: 'Answer lost',
  review: 'In review',
  paid: 'Paid',
  cancelled: 'Cancelled',
};

export const TRANSFER_KIND_WORDS: Record<string, string> = {
  share: 'To recipient',
  back: 'Back to TipMe',
  return: 'Returned to recipient',
  sweep: 'From their old account',
  moved: 'Old balance to recipient',
};

/** Why a transfer is in review (P13). */
export const REVIEW_REASON_WORDS: Record<string, string> = {
  provider: 'the payment partner’s answer needs a person',
  staff: 'held by staff',
  same_bank: 'a shared bank account',
  dispute: 'an open dispute',
  refund: 'a refund',
};

/** Whether a page a shared bank account holds is direct or on You collect (spec 2026-12-05 §4.5). */
export const SAME_BANK_KIND_WORDS: Record<'direct' | 'collect', string> = {
  direct: 'Direct',
  collect: 'You collect',
};

export const DISPUTE_STATUS_WORDS: Record<string, string> = {
  open: 'Open',
  responded: 'Answered',
  won: 'Won',
  lost: 'Lost',
  closed: 'Closed, no ruling',
};

/** The evidence state from TipMe's own records (never guessed from the dispute's status). */
export const EVIDENCE_WORDS: Record<string, string> = {
  none: 'Not started',
  draft: 'Files added, not sent',
  sending: 'Approved, being submitted',
  submitted: 'Submitted',
  refused: 'Refused by the payment partner',
};

export const PAUSED_WORDS: Record<string, string> = {
  amount: 'Paused: holding cap amount reached',
  days: 'Paused: holding cap days passed',
};

/** The tabs of the You collect area, each shown to whoever can read it. */
export const COLLECT_TABS: { href: string; label: string; needs: string }[] = [
  { href: '/ops/collect', label: 'Overview', needs: 'collect.view' },
  { href: '/ops/collect/held', label: 'Held money', needs: 'collect.view' },
  { href: '/ops/collect/transfers', label: 'Transfers', needs: 'collect.view' },
  { href: '/ops/collect/disputes', label: 'Disputes', needs: 'collect.view' },
  // Task 15 follow-up: TipMe's own money against what it holds (Task 11's reserve readings).
  { href: '/ops/collect/reserve', label: 'Reserve', needs: 'collect.view' },
  { href: '/ops/collect/unclaimed', label: 'Unclaimed', needs: 'collect.view' },
  { href: '/ops/collect/settings', label: 'Settings', needs: 'fees.manage' },
  // Bank-name check (spec 2026-12-09 §3.3): the bank's account name beside the legal name.
  {
    href: '/ops/collect/bank-names',
    label: 'Bank names',
    needs: 'bank_names.review',
  },
];

/** How the bank's account name compared with the legal name (spec 2026-12-09 §3.3). */
export const BANK_NAME_OUTCOME_WORDS: Record<
  'partial' | 'none' | 'unavailable',
  string
> = {
  partial: 'Partly matches',
  none: 'Doesn’t match',
  unavailable: 'Couldn’t read the bank’s name',
};

/** Where a bank-name review came from: a bank being added, or the one-off check of saved banks. */
export const BANK_NAME_SOURCE_WORDS: Record<'add' | 'backfill', string> = {
  add: 'Found when adding',
  backfill: 'Found in the one-off check',
};

/** Whole days, for the held list: "3 days", "1 day", "today". */
export function daysWords(days: number): string {
  if (days <= 0) return 'today';
  return days === 1 ? '1 day' : `${days} days`;
}

export const fileWords = (contentType: string, bytes: number) =>
  `${contentType === 'application/pdf' ? 'PDF' : contentType === 'image/png' ? 'PNG' : 'JPEG'}, ${
    bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }`;

/** The reserve's level per currency (Task 11), in staff words. */
export const RESERVE_LEVEL_WORDS: Record<string, string> = {
  ok: 'OK',
  warning: 'Warning',
  critical: 'Critical',
  broken: 'Broken: held money isn’t covered',
  unknown: 'Couldn’t be read',
};
