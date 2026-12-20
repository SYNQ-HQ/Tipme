/*
 * How the admin changelog screens put an entry into words (changelog plan, Design §5). Type-only
 * imports, so the rules can be tested alone, and no provider's name: the hint and problem words
 * are read by staff who then write what users read.
 */
import type {
  ChangelogTextProblem,
  OpsChangelogRow,
  OpsChangelogView,
} from '@tipme/contracts';

export const CHANGELOG_VIEW_CHOICES: {
  view: OpsChangelogView;
  label: string;
}[] = [
  { view: 'all', label: 'All' },
  { view: 'drafts', label: 'Drafts' },
  { view: 'users', label: 'For users' },
  { view: 'staff', label: 'Staff only' },
  // Public API step 13 (board W1 list): entries with a "For developers" note.
  { view: 'developers', label: 'Developers' },
];

/** The filter a `?view=` names; anything else is All. */
export function changelogView(
  raw: string | null | undefined,
): OpsChangelogView {
  return (
    CHANGELOG_VIEW_CHOICES.find((choice) => choice.view === raw)?.view ?? 'all'
  );
}

// "6 Nov": the day it went live, in Lagos time.
const shortDay = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Africa/Lagos',
});

/** The state stamp on a row and on the entry page. */
export function changelogStamp(
  row: Pick<OpsChangelogRow, 'state' | 'stagingAt' | 'liveAt'>,
): string {
  switch (row.state) {
    case 'draft':
      return 'Draft';
    case 'recorded':
      return 'Recorded';
    case 'withdrawn':
      return 'Withdrawn';
    case 'approved':
      return row.stagingAt
        ? 'Approved · on staging'
        : 'Approved · not on staging yet';
    case 'live':
      return row.liveAt
        ? `Live ${shortDay.format(new Date(row.liveAt))}`
        : 'Live';
  }
}

/** What else staff should know at a glance: an edit users don't read yet, a request waiting. */
export function changelogNotes(
  row: Pick<
    OpsChangelogRow,
    'unapprovedEdit' | 'waitingRequestId' | 'editedSinceAsking'
  >,
): string[] {
  const notes: string[] = [];
  if (row.unapprovedEdit) notes.push('Edited, waiting for approval');
  if (row.waitingRequestId) {
    notes.push('Waiting in Approvals');
    // Approving that request now would stop without running: it asked about an older text.
    if (row.editedSinceAsking === true) notes.push('Edited since asking');
  }
  return notes;
}

const PROBLEM_WORDS: Record<ChangelogTextProblem, string> = {
  provider_name:
    'It names our payment partner. Users never see their name: say “our payment partner”, or leave it out.',
  regulatory_claim:
    'It sounds like TipMe is licensed, regulated, approved or guaranteed by someone. Say what changed, without that.',
  too_long: 'It is longer than 280 characters.',
  link_host: 'It links somewhere other than docs.usetipme.xyz.',
};

/** Why a user text can't be shown, in words; names the server doesn't send are skipped. */
export function problemWords(problems: readonly string[]): string[] {
  return problems.flatMap((problem) =>
    problem in PROBLEM_WORDS
      ? [PROBLEM_WORDS[problem as ChangelogTextProblem]]
      : [],
  );
}

// Board W1 (public API step 13): one message for a partner's name or a promise, as the board words it.
const DEVELOPER_PROBLEM_WORDS: Record<ChangelogTextProblem, string> = {
  provider_name:
    'Don’t name payment partners or promise payout times. Say what changed in the API.',
  regulatory_claim:
    'Don’t name payment partners or promise payout times. Say what changed in the API.',
  too_long: 'Keep it to 1,000 characters.',
  link_host:
    'Link only to docs.usetipme.xyz, or to a page on it like /guides/webhooks.',
};

/**
 * Why a developer note can't be shown, in words, each said once. Takes the note's own problem names
 * (from the entry) or a refusal's reason, where the note's names carry a developer_ prefix.
 */
export function developerProblemWords(problems: readonly string[]): string[] {
  const prefixed = problems.some((p) => p.startsWith('developer_'));
  const names = prefixed
    ? problems
        .filter((p) => p.startsWith('developer_'))
        .map((p) => p.slice('developer_'.length))
    : problems;
  const words = names.flatMap((name) =>
    name in DEVELOPER_PROBLEM_WORDS
      ? [DEVELOPER_PROBLEM_WORDS[name as ChangelogTextProblem]]
      : [],
  );
  return [...new Set(words)];
}

export type DeveloperPreviewPart =
  | { kind: 'area' | 'text' | 'code'; text: string }
  | { kind: 'link'; text: string; href: string };

const DOCS = 'https://docs.usetipme.xyz';
// The rule of developerLinkAllowed in @tipme/contracts and of the docs renderer
// (apps/docs/lib/whats-new-render.mjs); a test checks the three agree.
const DOCS_LINK = /^https:\/\/docs\.usetipme\.xyz(\/[A-Za-z0-9\/._~#?=%-]*)?$/;
const DOCS_PATH = /^\/(?![\/\\])[A-Za-z0-9\/._~#?=%-]*$/;
export const previewLinkAllowed = (target: string) =>
  DOCS_LINK.test(target) || DOCS_PATH.test(target);
const LINK = /\[([^\]\n]*)\]\(([^)\s]*)\)/g;
const BARE =
  /(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>`]*|[^\s@<>`()[\]]+@[^\s@<>`()[\]]+\.[a-z]{2,}/gi;

/** Plain text as the docs draw it: a bare docs address is a link, any other address is code. */
function bareParts(text: string): DeveloperPreviewPart[] {
  const parts: DeveloperPreviewPart[] = [];
  let at = 0;
  for (const match of text.matchAll(BARE)) {
    if (match.index > at)
      parts.push({ kind: 'text', text: text.slice(at, match.index) });
    // Trailing punctuation ends a sentence, not the address, as on the docs page.
    const address = match[0].replace(/[.,;:!?]+$/, '');
    parts.push(
      DOCS_LINK.test(address)
        ? { kind: 'link', text: address, href: address }
        : { kind: 'code', text: address },
    );
    at = match.index + address.length;
  }
  if (at < text.length) parts.push({ kind: 'text', text: text.slice(at) });
  return parts;
}

/** Text outside code: a link to the docs stays a link (to its full address), any other keeps its words. */
function textParts(text: string): DeveloperPreviewPart[] {
  const parts: DeveloperPreviewPart[] = [];
  let at = 0;
  for (const match of text.matchAll(LINK)) {
    parts.push(...bareParts(text.slice(at, match.index)));
    const [, label = '', target = ''] = match;
    parts.push(
      previewLinkAllowed(target)
        ? {
            kind: 'link',
            text: label,
            href: target.startsWith('/') ? `${DOCS}${target}` : target,
          }
        : { kind: 'text', text: label },
    );
    at = match.index + match[0].length;
  }
  parts.push(...bareParts(text.slice(at)));
  return parts;
}

/**
 * What developers would read, as the docs page draws it: the area (text before the first colon,
 * up to 30 characters) in bold, `backticks` as code, links to the docs as links, other links as
 * their words, addresses off the docs as code, everything else as plain text.
 */
export function developerPreview(note: string): DeveloperPreviewPart[] {
  const parts: DeveloperPreviewPart[] = [];
  let rest = note;
  const area = /^([^:`[\]]{1,30}):(?!\/)/.exec(rest);
  if (area) {
    parts.push({ kind: 'area', text: `${area[1]}:` });
    rest = rest.slice(area[0].length);
  }
  const code = /`([^`]+)`/g;
  let at = 0;
  for (const match of rest.matchAll(code)) {
    parts.push(...textParts(rest.slice(at, match.index)));
    parts.push({ kind: 'code', text: match[1]! });
    at = match.index + match[0].length;
  }
  parts.push(...textParts(rest.slice(at)));
  return parts;
}

/** Characters as the server counts them (code points), so the live count matches its limit. */
export const codePointCount = (text: string) => Array.from(text).length;

/** The staff text's first line, for the list. */
export const firstLine = (text: string) => (text.split('\n')[0] ?? '').trim();
