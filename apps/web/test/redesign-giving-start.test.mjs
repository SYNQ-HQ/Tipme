import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkTitle,
  detailsLine,
  isGivingRegisterPath,
  paperLine,
  registerWords,
  whatIsMissing,
  whyNot,
} from '../src/lib/redesign-giving-start.ts';
import { givingInside, givingPartOf } from '../src/lib/redesign-giving.ts';

// Adding an organisation and sending its details (batch 10, approved 27 Dec 2026).

test('sending your details is a page inside Details, at the address every mail and notice uses', () => {
  assert.equal(givingInside('#verification'), 'check');
  assert.equal(givingPartOf('#verification'), 'details');
  for (const hash of ['', '#details', '#profile', '#look', '#money', '#main'])
    assert.equal(givingInside(hash), null, hash);
});

test('only the register page itself draws the form', () => {
  assert.equal(isGivingRegisterPath('/dashboard/giving/register'), true);
  assert.equal(isGivingRegisterPath('/dashboard/giving/register/'), true);
  for (const path of [
    '/dashboard/giving',
    '/dashboard/giving/register/x',
    null,
  ])
    assert.equal(isGivingRegisterPath(path), false, String(path));
});

test('Details says where the check stands, and who has to do something', () => {
  const line = (status, verification, role = 'owner') =>
    detailsLine({ status, verification, role });
  assert.deepEqual(line('pending', 'draft'), {
    title: 'Send your details to TipMe',
    now: 'So you can take gifts',
    opens: true,
    needsYou: false,
  });
  assert.deepEqual(line('pending', 'more_needed'), {
    title: 'Send your details to TipMe',
    now: 'TipMe needs one more thing',
    opens: true,
    needsYou: true,
  });
  for (const role of ['owner', 'hq_admin'])
    assert.deepEqual(line('pending', 'submitted', role), {
      title: 'What you sent to TipMe',
      now: 'We’re checking',
      opens: true,
      needsYou: false,
    });
  // An HQ admin can't send them, so nothing is asked of them.
  for (const state of ['draft', 'more_needed'])
    assert.deepEqual(line('pending', state, 'hq_admin'), {
      title: 'Send your details to TipMe',
      now: 'The owner sends them',
      opens: true,
      needsYou: false,
    });
  assert.equal(line('verified', 'approved').title, 'Verified by TipMe');
  assert.equal(line('verified', 'approved').opens, false);
  assert.equal(line('suspended', 'approved').title, 'Paused by TipMe');
  assert.equal(line('suspended', 'approved').opens, false);
});

test('what is missing is what the API needs: both names, and each required paper', () => {
  const draft = {
    registeredName: ' ',
    registrationNumber: '',
    contactPerson: '',
    authorityNote: '',
  };
  assert.deepEqual(whatIsMissing({ missing: ['proof_of_authority'] }, draft), {
    registeredName: 'Enter the registered name.',
    contactPerson: 'Enter a name.',
    proof_of_authority: 'Add this one.',
  });
  // The number and the note may stay empty.
  assert.deepEqual(
    whatIsMissing(
      { missing: [] },
      { ...draft, registeredName: 'Hope Trustees', contactPerson: 'Ada' },
    ),
    {},
  );
});

test('a paper is named by its file while that is known, else by the day it was added', () => {
  const size = 1_258_291;
  const uploadedAt = '2026-12-23T23:30:00Z';
  assert.equal(
    paperLine({ name: 'Certificate photo.jpg', size, uploadedAt }),
    'Certificate photo.jpg, 1.2 MB',
  );
  // Lagos is an hour ahead: that night is already the 24th.
  assert.equal(paperLine({ size, uploadedAt }), '1.2 MB, added 24 December');
});

test('a refused field is told what to do; an address says which rule stopped it', () => {
  assert.equal(
    registerWords('name', 'Enter a name, up to 80 characters.'),
    'Enter its name, up to 80 characters.',
  );
  assert.equal(
    registerWords(
      'slug',
      'Use 3 to 40 lower-case letters, numbers and hyphens inside.',
    ),
    'Use 3 to 40 small letters, numbers and hyphens.',
  );
  assert.equal(
    registerWords('slug', 'That address is taken. Try another.'),
    'Another organisation uses that. Try another.',
  );
  // One kept for TipMe isn't another organisation's: the API's own words stay.
  assert.equal(
    registerWords('slug', 'That address is kept for TipMe. Try another.'),
    'That address is kept for TipMe. Try another.',
  );
  assert.equal(
    registerWords('contactName', 'Enter a name, up to 80 characters.'),
    'Enter a name.',
  );
  assert.equal(
    registerWords('contactEmail', 'Enter an email address.'),
    'Enter an email, like name@example.com.',
  );
  assert.equal(registerWords('name', undefined), undefined);
});

test('the page inside Details is named for what it is now', () => {
  const title = (status, verification) => checkTitle({ status, verification });
  assert.equal(title('pending', 'not_started'), 'Send your details');
  assert.equal(title('pending', 'more_needed'), 'Send your details');
  assert.equal(title('pending', 'submitted'), 'What you sent to TipMe');
  assert.equal(title('verified', 'approved'), 'TipMe’s check');
  assert.equal(title('suspended', 'approved'), 'TipMe’s check');
});

test('a failure is said once, then what to do', () => {
  assert.equal(
    whyNot('That didn’t save. Try again in a moment.'),
    'Try again in a moment.',
  );
  assert.equal(
    whyNot('You’ve sent a lot of these. Try again in an hour.'),
    'You’ve sent a lot of these. Try again in an hour.',
  );
});
