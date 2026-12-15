import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EDIT_TARGETS,
  PREVIEW_EDIT,
  PREVIEW_EDIT_LOCKED,
  editFrom,
  editedProfile,
  editMessage,
  isPreviewMessage,
  lockedMessage,
  showsEdit,
} from '../src/app/studio-preview/preview-message.ts';

// The poster Studio types the name, what you do, the bio and (Pro) the amounts on the real styled
// preview (coordinator ruling I5): the frame lays its own fields over them and posts what was
// typed back to the editor, which saves it with Settings' rules.

test('an edit message carries a field, the text, and an index for an amount', () => {
  assert.ok(isPreviewMessage(editMessage('displayName', 'Ada')));
  assert.ok(isPreviewMessage(editMessage('bio', 'Line one.\nLine two.')));
  assert.ok(isPreviewMessage(editMessage('amount', '7,500', 2)));
  assert.deepEqual(editMessage('amount', '7,500', 2), {
    type: PREVIEW_EDIT,
    field: 'amount',
    text: '7,500',
    index: 2,
  });
});

test('anything else is not an edit', () => {
  const bad = [
    { type: PREVIEW_EDIT, field: 'email', text: 'x' },
    { type: PREVIEW_EDIT, field: 'bio' },
    { type: PREVIEW_EDIT, field: 'bio', text: 5 },
    { type: PREVIEW_EDIT, field: 'amount', text: '1' },
    { type: PREVIEW_EDIT, field: 'amount', text: '1', index: -1 },
    { type: PREVIEW_EDIT, field: 'amount', text: '1', index: 1.5 },
    { type: PREVIEW_EDIT, field: 'bio', text: 'x'.repeat(5001) },
    { type: PREVIEW_EDIT_LOCKED, field: 'bio' },
  ];
  for (const data of bad) assert.equal(isPreviewMessage(data), false);
  assert.ok(isPreviewMessage(lockedMessage()));
});

test('the editor takes an edit only from its own frame, on its own origin', () => {
  const frame = {};
  const origin = 'https://usetipme.xyz';
  const data = editMessage('role', 'DJ');
  assert.deepEqual(editFrom({ source: frame, origin, data }, frame, origin), {
    field: 'role',
    text: 'DJ',
  });
  assert.equal(editFrom({ source: {}, origin, data }, frame, origin), null);
  assert.equal(
    editFrom(
      { source: frame, origin: 'https://evil.test', data },
      frame,
      origin,
    ),
    null,
  );
  assert.deepEqual(
    editFrom({ source: frame, origin, data: lockedMessage() }, frame, origin),
    { locked: true },
  );
});

test('the frame lays its fields only when the editor asks', () => {
  assert.equal(showsEdit(null), false);
  assert.equal(showsEdit({}), false);
  assert.equal(showsEdit({ edit: { amounts: false, bioHidden: false } }), true);
});

test('every style’s name, what you do, bio and amounts are found by the renderer’s own classes', () => {
  // Classic draws today's identity (#profile-name, .profile-role, .profile-bio); the other styles
  // draw parts.tsx's (#studio-name, .studio-meta__role or .studio-kicker, .studio-bio). Every tip
  // form draws its amounts as radio inputs in .amount-options.
  assert.match(EDIT_TARGETS.displayName, /#studio-name/);
  assert.match(EDIT_TARGETS.displayName, /#profile-name/);
  assert.match(EDIT_TARGETS.role, /\.profile-role/);
  assert.match(EDIT_TARGETS.role, /\.studio-meta__role/);
  assert.match(EDIT_TARGETS.role, /\.studio-kicker/);
  assert.match(EDIT_TARGETS.bio, /\.profile-bio/);
  assert.match(EDIT_TARGETS.bio, /\.studio-bio/);
  assert.match(EDIT_TARGETS.amount, /\.amount-options/);
});

// The fields edit the page's own text in place (reference #/studio): the page itself draws what
// is typed and, for an empty what-you-do or bio, a placeholder in its own line, so nothing is laid
// over the handle or the Tip line.
const base = { displayName: 'Ada', handle: 'ada', plan: 'free' };

test('an empty what-you-do and bio are drawn as placeholders in their own lines', () => {
  const { profile, placeholders } = editedProfile(
    base,
    { bioHidden: false },
    null,
  );
  assert.equal(profile.role, 'What you do');
  assert.equal(profile.bio, 'Add a short bio');
  assert.deepEqual(placeholders, ['role', 'bio']);
  assert.equal(profile.displayName, 'Ada');
  assert.equal(base.role, undefined, 'the stored profile is left alone');
});

test('stored text is drawn as it is, and a hidden bio gets no placeholder', () => {
  const { profile, placeholders } = editedProfile(
    { ...base, role: 'Chef' },
    { bioHidden: true },
    null,
  );
  assert.equal(profile.role, 'Chef');
  assert.equal(profile.bio, undefined);
  assert.deepEqual(placeholders, []);
});

test('what is being typed is drawn as you go; cleared, it falls back to the placeholder', () => {
  assert.equal(
    editedProfile(
      base,
      { bioHidden: false },
      { field: 'bio', text: 'Line one\nLine two' },
    ).profile.bio,
    'Line one\nLine two',
  );
  assert.equal(
    editedProfile(
      base,
      { bioHidden: false },
      { field: 'displayName', text: 'Ada Lovelace' },
    ).profile.displayName,
    'Ada Lovelace',
  );
  const cleared = editedProfile(
    { ...base, role: 'Chef' },
    { bioHidden: false },
    { field: 'role', text: '  ' },
  );
  assert.equal(cleared.profile.role, 'What you do');
  assert.deepEqual(cleared.placeholders, ['role', 'bio']);
  // A cleared name keeps the stored one on the page (the field over it shows the empty text).
  assert.equal(
    editedProfile(
      base,
      { bioHidden: false },
      { field: 'displayName', text: '' },
    ).profile.displayName,
    'Ada',
  );
});
