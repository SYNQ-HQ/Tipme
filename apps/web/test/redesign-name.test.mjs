import assert from 'node:assert/strict';
import test from 'node:test';
import {
  nameAnswer,
  nameDay,
  nameLine,
  nameProblem,
} from '../src/lib/redesign-name.ts';

// Business Pro's new names in the dashboard (board batch 49, approved 1 Jan 2027).

const NONE = {
  left: 3,
  nextOn: null,
  waiting: null,
  refused: null,
  bankChecked: false,
};

test('under the name: the way to change it, what it comes with, or nothing while TipMe checks one', () => {
  assert.equal(nameLine('pro', NONE), 'change');
  // With none left it still opens, to say when the next one does.
  assert.equal(nameLine('pro', { ...NONE, left: 0 }), 'change');
  assert.equal(nameLine('free', NONE), 'plan');
  const waiting = { id: 'one', name: 'Mama Put Kitchen' };
  for (const plan of ['pro', 'free'])
    assert.equal(nameLine(plan, { ...NONE, waiting }), 'none');
});

test('a name is checked before it is sent', () => {
  const said = (name) => nameProblem(name, 'Mama Put');
  assert.equal(said('Mama Put Kitchen'), null);
  assert.equal(said('   '), 'Enter the new name.');
  assert.equal(said(' Mama  Put '), 'That’s its name now.');
  for (const name of ['mamaput.com', 'Call 08031234567', 'a@b.example'])
    assert.equal(
      said(name),
      'Links, emails and phone numbers can’t go here.',
      name,
    );
});

test('what the API refuses is said plainly', () => {
  assert.equal(
    nameAnswer('BUSINESS_NAME_WAITING'),
    'TipMe is already checking a new name.',
  );
  assert.equal(nameAnswer('BUSINESS_NAME_LIMIT'), 'You’ve used all 3 changes.');
  assert.equal(
    nameAnswer('BUSINESS_PRO_REQUIRED'),
    'New names come with Business Pro.',
  );
  assert.equal(nameAnswer('NETWORK'), 'That didn’t send. Please try again.');
});

test('the day the next change opens, in Lagos', () => {
  assert.equal(nameDay('2027-05-13T23:00:00.000Z'), '14 May 2027');
});
