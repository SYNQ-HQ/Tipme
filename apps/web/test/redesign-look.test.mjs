import assert from 'node:assert/strict';
import test from 'node:test';
import { businessPictureSource } from '../src/lib/avatar-source.ts';
import {
  addedHours,
  dayRows,
  lookHub,
  lookProblem,
  lookState,
  placeNow,
  setRow,
  splitsDays,
  timesMissing,
  welcomeCount,
} from '../src/lib/redesign-look.ts';

// Business Pro's customers' page in the dashboard (board batch 49, approved 1 Jan 2027).

const NONE = {
  colour: null,
  welcome: null,
  coverPath: null,
  places: [{ locationId: 'yaba', name: 'Yaba', photoPath: null, hours: null }],
};
const nine = { open: '09:00', close: '22:00' };
const late = { open: '09:00', close: '23:30' };
const WEEK = [nine, nine, nine, nine, late, late, null];

test('the list on a phone says what is here, or what it comes with', () => {
  assert.equal(lookHub('pro'), 'Cover, colour, welcome');
  assert.equal(lookHub('free'), 'With Business Pro');
  assert.equal(lookHub(undefined), 'With Business Pro');
});

test('a page kept from Business Pro is shown as kept; one never made is offered', () => {
  assert.equal(lookState('pro', NONE), 'open');
  assert.equal(lookState('free', NONE), 'locked');
  assert.equal(lookState('free', { ...NONE, colour: 'leaf' }), 'ended');
  assert.equal(
    lookState('free', { ...NONE, coverPath: '/v1/business-covers/a/1.webp' }),
    'ended',
  );
  assert.equal(
    lookState('free', {
      ...NONE,
      places: [{ ...NONE.places[0], hours: WEEK }],
    }),
    'ended',
  );
});

test('the welcome is counted the way it is checked', () => {
  assert.equal(
    welcomeCount('Welcome. Eat well, and thank the person who served you.'),
    '55 of 120',
  );
  assert.equal(welcomeCount('👋🏾'), '2 of 120');
  assert.equal(welcomeCount(''), '0 of 120');
});

test('days are set three stretches at a time until a place needs each its own', () => {
  assert.equal(splitsDays(null), false);
  assert.equal(splitsDays(WEEK), false);
  assert.equal(splitsDays([nine, late, nine, nine, late, late, null]), true);
  assert.deepEqual(
    dayRows(WEEK, false).map(({ name, hours }) => [name, hours]),
    [
      ['Monday to Thursday', nine],
      ['Friday and Saturday', late],
      ['Sunday', null],
    ],
  );
  assert.deepEqual(
    dayRows(WEEK, true).map(({ name }) => name),
    [
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ],
  );
});

test('changing a row changes every day in it and no other', () => {
  const [weekdays] = dayRows(WEEK, false);
  assert.deepEqual(setRow(WEEK, weekdays, null), [
    null,
    null,
    null,
    null,
    late,
    late,
    null,
  ]);
  const [, tuesday] = dayRows(WEEK, true);
  assert.deepEqual(setRow(WEEK, tuesday, late)[1], late);
  assert.deepEqual(setRow(WEEK, tuesday, late)[0], nine);
  assert.deepEqual(WEEK[0], nine);
});

test('hours added to a closed day start from the place’s own', () => {
  assert.deepEqual(addedHours(WEEK), nine);
  assert.deepEqual(addedHours(Array(7).fill(null)), nine);
  assert.deepEqual(
    addedHours([null, late, null, null, null, null, null]),
    late,
  );
});

test('a day opened with one time left empty isn’t sent', () => {
  assert.equal(timesMissing(WEEK), false);
  assert.equal(
    timesMissing([{ open: '', close: '22:00' }, ...WEEK.slice(1)]),
    true,
  );
});

test('a place’s row says its hours, its photo, or what to add', () => {
  const place = NONE.places[0];
  const photoPath = '/v1/place-photos/a/1.webp';
  assert.equal(placeNow(place), 'Add a photo and hours');
  assert.equal(
    placeNow({ ...place, hours: WEEK }),
    'Open 09:00 to 22:00 most days',
  );
  assert.equal(placeNow({ ...place, photoPath }), 'Add its hours');
});

test('a refused save says what to do', () => {
  assert.equal(
    lookProblem('VALIDATION_FAILED'),
    'Links, emails and phone numbers can’t go here.',
  );
  assert.equal(
    lookProblem('BUSINESS_PRO_REQUIRED'),
    'Renew Business Pro to change this.',
  );
  assert.equal(lookProblem('NETWORK'), 'That didn’t save. Please try again.');
});

test('only a business’s own picture is drawn on its page', () => {
  const id = '0b6c6f0e-3c1f-4c55-9a53-6d2f7f6a1c11';
  const api = 'https://api.example';
  for (const kind of ['business-covers', 'place-photos']) {
    const path = `/v1/${kind}/${id}/3.webp`;
    assert.equal(businessPictureSource(path, api), `${api}${path}`);
    assert.equal(
      businessPictureSource(path, api, true),
      `${api}/v1/${kind}/${id}/3-small.webp`,
    );
  }
  for (const path of [
    `/v1/avatars/${id}/3.webp`,
    `//evil.example/v1/place-photos/${id}/3.webp`,
    `/v1/place-photos/${id}/3.webp") no-repeat`,
    undefined,
    null,
  ])
    assert.equal(businessPictureSource(path, api), null);
});
