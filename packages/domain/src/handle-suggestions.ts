/*
 * A username to offer someone who hasn't picked one (owner-approved, 26 Dec 2026). It comes from
 * their own email address and is shown only to them, in an email to that address.
 */

/** Words that name a mailbox or greet, not a person. */
const GENERAL = new Set(
  'info admin contact hello hi mail email office sales support team booking bookings the official real me my its iam mr mrs miss dr'.split(
    ' ',
  ),
);
/** Mail companies: their names are never the person's business. */
const MAIL_COMPANIES = new Set(
  'gmail googlemail yahoo ymail rocketmail outlook hotmail live msn icloud me mac aol proton protonmail zoho gmx mail'.split(
    ' ',
  ),
);
/** Second parts of a business's own address, as in mamaput.com.ng or mamaput.co.uk. */
const BUSINESS_ENDINGS = new Set(['com', 'co', 'org', 'net', 'biz', 'name']);
/** Endings of schools and offices: the name before them is never the person's. */
const PUBLIC_ENDINGS = new Set(['edu', 'ac', 'sch', 'gov', 'mil']);
/** Short enough to say aloud and to fit the email; a username itself may be 30. */
const SUGGESTION = /^[a-z_]{3,20}$/;

/** The words in part of an address: accents off, numbers dropped (often a birth year or a phone). */
const wordsOf = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word && !GENERAL.has(word));

/**
 * The business's name in its own address, or '' for a mail company, a school, an office or part of a
 * longer address (students.example.com), which say nothing about the person.
 */
function businessName(domain: string): string {
  const [name = '', ...ending] = domain.toLowerCase().split('.');
  const own =
    ending.length === 1 ||
    (ending.length === 2 && BUSINESS_ENDINGS.has(ending[0]!));
  if (!own || MAIL_COMPANIES.has(name)) return '';
  return ending.some((part) => PUBLIC_ENDINGS.has(part)) ? '' : name;
}

/**
 * Usernames to try, best first; empty when the address holds no usable name. Reserved and taken
 * names are not left out: the caller checks each.
 */
export function suggestedHandles(email: string): string[] {
  const [local = '', domain = ''] = email.split('@');
  // One real word: single letters are what is left of a code (x7k2m9).
  const enough = (words: string[]) => words.some((word) => word.length >= 3);
  let words = wordsOf(local.split('+')[0]!);
  if (!enough(words)) words = wordsOf(businessName(domain));
  if (!enough(words)) return [];
  const first = words[0]!;
  const last = words.length > 1 ? words.at(-1)! : null;
  const whole = words.join('');
  return [
    ...new Set([
      words.join('_'),
      whole,
      ...(last ? [`${first}_${last}`, `${first}_${last[0]!}`] : []),
      `its_${whole}`,
      `iam_${whole}`,
      `${whole}_ng`,
    ]),
  ].filter((handle) => SUGGESTION.test(handle));
}
