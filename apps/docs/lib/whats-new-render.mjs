/*
 * The What's new page (public API step 13, board W2), made at build time from the changelog's
 * developer notes. Pure: no fetch, no files. The notes are staff text, so this is an injection path
 * into MDX (which can run code): every character MDX or Markdown could read as syntax is escaped,
 * and only inline code, bold and links to the docs survive. Never raw HTML, never an expression,
 * never an import or export, never an image.
 */

// The same rule as developerLinkAllowed in @tipme/contracts (the approval check): the docs host or a
// path on it, plain URL characters only. Never `\\ ( ) < >`, whitespace or `&` (a character
// reference like `&#47;` decodes to a slash), so nothing can turn into `//host` or `/\\host`. The
// target is checked exactly as it is written into the page, never cleaned afterwards.
const DOCS_LINK = /^https:\/\/docs\.usetipme\.xyz(\/[A-Za-z0-9\/._~#?=%-]*)?$/;
const DOCS_PATH = /^\/(?![\/\\])[A-Za-z0-9\/._~#?=%-]*$/;
export const linkAllowed = (target) =>
  DOCS_LINK.test(target) || DOCS_PATH.test(target);

// Markdown/MDX punctuation that can start syntax. `*` stays (bold is allowed); `_` stays (plain
// emphasis, harmless). The backslash goes first, so a note's own `\{` can't undo an escape.
const SPECIAL = /[\\{}<>[\]!`&#|~]/g;
const escapePlain = (text) => text.replace(SPECIAL, (c) => `\\${c}`);

// Bare addresses: GFM turns them into links by matching the text after escapes are resolved, so no
// escape can stop it. One that isn't on the docs becomes inline code instead: shown, never a link.
const BARE =
  /(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>`]*|[^\s@<>`()[\]]+@[^\s@<>`()[\]]+\.[a-z]{2,}/gi;
function escapeText(text) {
  let out = '';
  let at = 0;
  for (const match of text.matchAll(BARE)) {
    out += escapePlain(text.slice(at, match.index));
    // Trailing punctuation ends a sentence, not the address (as GFM reads it).
    const address = match[0].replace(/[.,;:!?]+$/, '');
    // A docs address is written as an explicit link, so GFM never reads an escape after it as part
    // of the address (review round 2, N1).
    out += DOCS_LINK.test(address)
      ? `[${escapePlain(address)}](${address})`
      : `\`${address}\``;
    at = match.index + address.length;
  }
  return out + escapePlain(text.slice(at));
}

/** One run of text outside code: allowed links kept as links, everything else escaped. */
function escapeRun(run) {
  let out = '';
  let at = 0;
  for (const match of run.matchAll(/\[([^\]\n]*)\]\(([^)\s]*)\)/g)) {
    out += escapeText(run.slice(at, match.index));
    const [, label, target] = match;
    out += linkAllowed(target)
      ? `[${escapeText(label)}](${target})`
      : escapeText(label);
    at = match.index + match[0].length;
  }
  return out + escapeText(run.slice(at));
}

/**
 * The note as safe MDX: `inline code` kept as code (MDX never evaluates inside it), links to the
 * docs kept, every other `{ } < >` and Markdown starter escaped, and a leading import/export
 * defused. Whitespace collapses to single spaces, so the note is always one line.
 */
export function escapeMdx(text) {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  let out = '';
  let at = 0;
  for (const match of flat.matchAll(/`([^`]+)`/g)) {
    out += escapeRun(flat.slice(at, match.index));
    out += match[0];
    at = match.index + match[0].length;
  }
  out += escapeRun(flat.slice(at));
  // ESM at the start of a line is code in MDX. A note never starts a line, but defuse it anyway:
  // its first letter as a character reference reads the same and is never a keyword.
  return out.replace(/^(i)(mport\b)|^(e)(xport\b)/, (_, i, im, e, ex) =>
    i ? `&#105;${im}` : `&#101;${ex}`,
  );
}

// A note that only says there is nothing to say (as the changelog's own reader has it).
const NOTHING = /^[_*]*(none|nothing|n\/a)[_*.]*$/i;

const lagosDay = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Africa/Lagos',
});

/** The area (text before the first colon, up to 30 characters, no link in it) in bold, then the rest. */
function line(text) {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  const area = /^([^:`[\]]{1,30}):(?!\/)\s*/.exec(flat);
  if (!area) return `- ${escapeMdx(flat)}`;
  const name = escapeMdx(area[1].trim()).replace(/[*_]/g, (c) => `\\${c}`);
  return `- **${name}:** ${escapeMdx(flat.slice(area[0].length))}`;
}

/**
 * The page: front matter, the "not open" line while the live API is closed, then one section per
 * Lagos day, newest first, each note a bullet. No notes: the board's empty state.
 */
export function renderWhatsNew(feed, { apiOpen }) {
  const entries = feed.filter((e) => !NOTHING.test(e.text.trim()));
  const out = [
    '---',
    "title: What's new",
    'description: Changes for developers, newest first. From TipMe’s own changelog.',
    '---',
    '',
    '{/* Made by scripts/whats-new.mjs from the changelog feed. Do not edit by hand: change the entry in Ops → Changelog. */}',
    '',
  ];
  if (entries.length === 0) {
    out.push('<NothingYet />', '');
    return out.join('\n');
  }
  if (!apiOpen) out.push('<NotOpenYet />', '');
  const sorted = [...entries].sort(
    (a, b) => Date.parse(b.liveAt) - Date.parse(a.liveAt),
  );
  let day = null;
  for (const entry of sorted) {
    const today = lagosDay.format(new Date(entry.liveAt));
    if (today !== day) {
      if (day !== null) out.push('');
      out.push(`## ${today}`, '');
      day = today;
    }
    out.push(line(entry.text));
  }
  out.push('');
  return out.join('\n');
}
