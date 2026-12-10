import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareBankName, nameWords } from '../dist/index.js';

// Bank-name check on You collect (spec BC-3): the typed legal name against the name the bank returns.
const cases = [
  ['same order', 'Tobi', 'Adeyemi', 'TOBI ADEYEMI', 'match'],
  [
    'surname first with a middle name',
    'Tobi',
    'Adeyemi',
    'ADEYEMI TOBI OLUWASEUN',
    'match',
  ],
  ['case and punctuation', 'Tobi', 'Adeyemi', 'adeyemi, tobi.', 'match'],
  ['a title on the bank side', 'Tobi', 'Adeyemi', 'MR. ADEYEMI TOBI', 'match'],
  ['a Nigerian honorific', 'Tobi', 'Adeyemi', 'ALHAJI TOBI ADEYEMI', 'match'],
  [
    'a title word that is the real name',
    'Prince',
    'Adeyemi',
    'PRINCE ADEYEMI',
    'match',
  ],
  ['accents', 'Zoë', 'Adébáyọ̀', 'ZOE ADEBAYO', 'match'],
  ['apostrophe', 'Ngozi', "O'Brien", 'NGOZI OBRIEN', 'match'],
  [
    'hyphenated, one half at the bank',
    'Chidinma',
    'Okonkwo-Eze',
    'OKONKWO CHIDINMA',
    'match',
  ],
  [
    'hyphenated, joined at the bank',
    'Chidinma',
    'Okonkwo-Eze',
    'CHIDINMA OKONKWOEZE',
    'match',
  ],
  ['split at the bank', 'Oluwaseun', 'Bello', 'OLUWA SEUN BELLO', 'match'],
  [
    'extra words never block',
    'Tobi',
    'Adeyemi',
    'TOBI ADEYEMI ENTERPRISES',
    'match',
  ],
  ['married name, maiden at the bank', 'Ada', 'Eze', 'ADA OKAFOR', 'partial'],
  ['one name in common', 'Tobi', 'Adeyemi', 'TOBI NWOSU', 'partial'],
  ['an initial never passes', 'Tobi', 'Adeyemi', 'T. ADEYEMI', 'partial'],
  ['a typed initial never passes', 'T', 'Adeyemi', 'TOBI ADEYEMI', 'partial'],
  ['initials only', 'Tobi', 'Adeyemi', 'T A', 'partial'],
  ['a typo goes to review', 'Tobi', 'Adeyemi', 'TOBI ADEYEMMI', 'partial'],
  ['nothing in common', 'Tobi', 'Adeyemi', 'GRACE NWOSU', 'none'],
  ['titles only', 'Tobi', 'Adeyemi', 'CHIEF DR', 'none'],
  ['empty', 'Tobi', 'Adeyemi', '', 'none'],
];

for (const [name, first, last, bank, expected] of cases) {
  test(name, () => {
    assert.strictEqual(compareBankName({ first, last }, bank), expected);
  });
}

test('nameWords normalises accents, apostrophes and punctuation', () => {
  assert.deepEqual(nameWords('Mr. ADÉBÁYỌ̀-O’Brien'), [
    'mr',
    'adebayo',
    'obrien',
  ]);
});
