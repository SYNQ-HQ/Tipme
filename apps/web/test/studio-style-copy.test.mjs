import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { STUDIO_STYLES, TEMPLATE_COPY, tipWords } from '@tipme/contracts';
import { skinTipLabel } from '../src/components/tip-skin-label.ts';
import { POWERED_BY } from '../src/components/studio-styles/style-words.ts';
import {
  STARTER_DISMISS,
  STARTER_TITLE,
  STARTER_UNDO_LABEL,
  starterHintList,
  starterLine,
} from '../src/app/dashboard/studio/starter-layout.ts';
import { undoButtonName } from '../src/app/dashboard/studio/undo-stack.ts';
import { TEMPLATE_UI } from '../src/app/dashboard/studio/template-model.ts';
import { PROVIDER_GUARD_ROOTS } from './provider-guard-roots.mjs';

// The fixed words Creator and Professional show (addendum 2026-11-27-studio-creator-professional
// §5.1, §6.5, §6.6), read from the modules that draw them. Users never see the payment provider's
// name (owner, 1 Nov 2026), and no copy claims an approval TipMe does not hold (docs/00-DECISIONS.md).
const creatorLines = skinTipLabel('creator', null)?.lines ?? [];
const NEW_STYLE_COPY = [
  STUDIO_STYLES.creator.mood,
  STUDIO_STYLES.professional.mood,
  ...creatorLines,
  skinTipLabel('professional', null)?.name,
  skinTipLabel('professional', '200000')?.name,
  POWERED_BY.words,
  POWERED_BY.name,
];

test('the Creator and Professional copy names no payment provider and claims no approval', () => {
  // Read from the modules, and they are the decided words.
  assert.deepEqual(NEW_STYLE_COPY, [
    'Bold, personal, made to be shared',
    'Clean, composed, easy to trust',
    'Support my work',
    'Give, tip or appreciate',
    'Send a tip',
    'Send a ₦2,000 tip',
    'Powered by',
    'Powered by TipMe',
  ]);
  for (const words of NEW_STYLE_COPY) {
    assert.doesNotMatch(words, /bachs/i, words);
    assert.doesNotMatch(
      words,
      /\b(verified|licensed|regulated|approved|certified)\b/i,
      words,
    );
  }
  // And the provider-name guard reads the two styles' renderer and the contracts that hold their
  // names and moods.
  const webRoot = fileURLToPath(new URL('..', import.meta.url));
  const repoRoot = join(webRoot, '..', '..');
  const scanned = PROVIDER_GUARD_ROOTS.map((root) => `${root}/`);
  for (const dir of [
    join(webRoot, 'src/components/studio-styles'),
    join(repoRoot, 'packages/contracts/src'),
  ])
    assert.ok(
      scanned.some((root) => `${dir}/`.startsWith(root)),
      `${dir} is scanned`,
    );
});

// The starter's words (addendum §7.6; plan Task 7): its offer, its undo step and the hints the
// editor holds for its empty blocks.
test('the starter copy is the decided words, names no payment provider and claims no approval', () => {
  const words = [
    STARTER_TITLE,
    starterLine(5),
    starterLine(6),
    STARTER_DISMISS,
    undoButtonName(STARTER_UNDO_LABEL),
    ...starterHintList(),
  ];
  assert.deepEqual(words, [
    'Start with this layout',
    'Adds 5 empty blocks you can fill in or remove. Nothing on your page moves.',
    'Adds 6 empty blocks you can fill in or remove. Nothing on your page moves.',
    'No thanks',
    'Undo: starter layout added',
    'e.g. My work',
    'e.g. About me',
    'e.g. About me',
    'e.g. My portfolio',
    'e.g. Work with me',
  ]);
  for (const line of words) {
    assert.doesNotMatch(line, /bachs/i, line);
    assert.doesNotMatch(
      line,
      /\b(verified|licensed|regulated|approved|certified)\b/i,
      line,
    );
  }
});

// The template editor's and setup's words (templates design §9, §10; plan Tasks 7 and 9; rulings
// P-4 and T6-c): every TEMPLATE_UI string gets the guards NEW_STYLE_COPY gets (no provider name, no
// approval claimed, and the provider-name scan reads the file that holds them). They sit in their
// own test, not in NEW_STYLE_COPY, so the C/P list and its pin stay as they are (P-4). TEMPLATE_COPY
// is read in full by the template copy test below.
const templateUi = () => {
  const name = TEMPLATE_COPY.name.musician;
  const label = TEMPLATE_COPY.link['listen-spotify'];
  // Sample arguments for each sentence; a word with no arguments is read as it is.
  const say = {
    applied: [[name]],
    appliedSaid: [[name]],
    dropped: [[1], [2]],
    hidden: [[name, 'Creator']],
    selectName: [['Spotify']],
    use: [[label]],
    addYourLink: [[label]],
    changed: [['Spotify']],
    starter: [[name]],
    confirmTitle: [[name]],
  };
  return Object.entries(TEMPLATE_UI).flatMap(([key, words]) =>
    typeof words === 'function'
      ? (say[key] ?? [[]]).map((args) => [`ui ${key}`, words(...args)])
      : [[`ui ${key}`, words]],
  );
};

test('every TEMPLATE_UI string names no payment provider and claims no approval', () => {
  const words = templateUi();
  // Every key is read, each sentence with its sample arguments (22 keys; `dropped` twice).
  assert.equal(Object.keys(TEMPLATE_UI).length, 22);
  assert.deepEqual(
    [...new Set(words.map(([where]) => where.slice(3)))],
    Object.keys(TEMPLATE_UI),
  );
  assert.equal(words.length, 23);
  for (const [where, text] of words) {
    assert.equal(typeof text, 'string', where);
    assert.ok(text.trim().length > 0, where);
    assert.doesNotMatch(text, /bachs/i, where);
    assert.doesNotMatch(
      text,
      /\b(verified|licensed|regulated|approved|certified)\b/i,
      where,
    );
  }
  // And the provider-name guard reads the file that holds them.
  const webRoot = fileURLToPath(new URL('..', import.meta.url));
  const holder = join(webRoot, 'src/app/dashboard/studio/template-model.ts');
  assert.ok(
    PROVIDER_GUARD_ROOTS.some((root) => holder.startsWith(`${root}/`)),
    `${holder} is scanned`,
  );
});

// Page templates (spec 2026-11-28-page-templates §7.3; plan Task 6, ruling P-4): every word a
// template shows, read from contracts' TEMPLATE_COPY, and every Tip name and text the two skins
// make from a template's wording, with and without an amount, fitting the pill or not. The C/P list
// above and its pin stay as they are.
const templateCopy = () => {
  const words = [];
  for (const group of ['name', 'describe', 'link', 'hint'])
    for (const [id, text] of Object.entries(TEMPLATE_COPY[group]))
      words.push([`${group} ${id}`, text]);
  for (const id of Object.keys(TEMPLATE_COPY.tip)) {
    const tip = tipWords(id);
    words.push([`tip ${id}`, TEMPLATE_COPY.tip[id].line]);
    // The pill's "label · amount" words, whether or not a given amount fits.
    words.push([
      `tip ${id} withAmount`,
      TEMPLATE_COPY.tip[id].withAmount('₦2,000'),
    ]);
    // No amount; ₦2,000 (fits most pills); ₦200,000,000 (fits none).
    for (const amount of [null, '200000', '20000000000']) {
      const creator = skinTipLabel('creator', amount, tip);
      const professional = skinTipLabel('professional', amount, tip);
      words.push([`creator ${id} ${amount}`, creator.name]);
      words.push(...creator.lines.map((l) => [`creator ${id} line`, l]));
      words.push([`professional ${id} ${amount}`, professional.name]);
      words.push([`professional ${id} ${amount} text`, professional.text]);
    }
  }
  return words;
};

test('the template copy names no payment provider and claims no approval', () => {
  const words = templateCopy();
  // Every string of every group is read.
  const groups = ['name', 'describe', 'link', 'hint', 'tip'];
  const expected = groups.reduce(
    (n, g) => n + Object.keys(TEMPLATE_COPY[g]).length,
    0,
  );
  assert.equal(
    words.filter(([where]) => /^(name|describe|link|hint|tip) \S+$/.test(where))
      .length,
    expected,
  );
  // The words the page shows include the template's own, with and without the amount.
  const shown = new Set(words.map(([, text]) => text));
  for (const text of [
    'Tip the artist · ₦2,000',
    'Tip the artist, ₦200,000,000',
    'Send a ₦2,000 tip',
    'Fuel my next video Give, tip or appreciate ₦2,000',
    'Book a call',
    'e.g. Moments I love',
  ])
    assert.ok(shown.has(text), text);
  for (const [where, text] of words) {
    assert.equal(typeof text, 'string', where);
    assert.doesNotMatch(text, /bachs/i, where);
    assert.doesNotMatch(
      text,
      /\b(verified|licensed|regulated|approved|certified)\b/i,
      where,
    );
  }
});
