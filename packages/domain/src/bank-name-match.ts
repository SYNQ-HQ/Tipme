// Bank-name check on You collect (spec BC-3): compares the legal name a person typed with the account name the
// bank returns. Pure and offline. Only a full match passes on its own; a partial match goes to staff review.

export type BankNameMatch = 'match' | 'partial' | 'none';

// Honorifics a bank may add in front of a name. Lower case, no dots.
export const NAME_TITLES: readonly string[] = [
  'mr',
  'mrs',
  'ms',
  'miss',
  'mx',
  'dr',
  'chief',
  'alhaji',
  'alhaja',
  'alh',
  'hajia',
  'hajiya',
  'pastor',
  'pst',
  'engr',
  'eng',
  'prof',
  'rev',
  'revd',
  'sir',
  'hon',
  'barr',
  'arc',
  'deacon',
  'deaconess',
  'evang',
  'apostle',
  'bishop',
  'prince',
  'princess',
  'oba',
  'otunba',
  'mallam',
  'malam',
  'hrh',
];

const TITLE_SET: ReadonlySet<string> = new Set(NAME_TITLES);

/** Lower-case ASCII words: accents stripped, apostrophes removed, any other punctuation is a word break. */
export function nameWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('en')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((word) => word !== '');
}

function isFound(
  typed: string[],
  bank: string[],
  bankSet: ReadonlySet<string>,
): boolean {
  if (typed.some((word) => word.length >= 2 && bankSet.has(word))) return true;
  const joined = typed.join('');
  if (joined.length < 2) return false;
  if (bankSet.has(joined)) return true;
  for (let i = 0; i + 1 < bank.length; i += 1) {
    const a = bank[i] as string;
    const b = bank[i + 1] as string;
    if (a.length >= 2 && b.length >= 2 && a + b === joined) return true;
  }
  return false;
}

export function compareBankName(
  legal: { first: string; last: string },
  bankName: string,
): BankNameMatch {
  const first = nameWords(legal.first);
  const last = nameWords(legal.last);
  const typedAll = new Set([...first, ...last]);
  // A title the person typed is part of their name, so it stays on the bank side too.
  const bank = nameWords(bankName).filter(
    (word) => !TITLE_SET.has(word) || typedAll.has(word),
  );
  if (bank.length === 0) return 'none';
  const bankSet = new Set(bank);

  const firstFound = isFound(first, bank, bankSet);
  const lastFound = isFound(last, bank, bankSet);
  if (firstFound && lastFound) return 'match';
  if (firstFound || lastFound) return 'partial';

  if ([...typedAll].some((word) => word.length >= 2 && bankSet.has(word)))
    return 'partial';
  const initials = new Set([...typedAll].map((word) => word.charAt(0)));
  if (bank.some((word) => word.length === 1 && initials.has(word)))
    return 'partial';
  return 'none';
}
