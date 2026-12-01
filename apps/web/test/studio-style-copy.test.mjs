import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { STUDIO_STYLES } from '@tipme/contracts';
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
