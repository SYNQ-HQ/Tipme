import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  publicRedesignOn,
  resolveDashboardRedesign,
} from '../src/lib/dashboard-redesign.ts';
import {
  trialCardNow,
  trialCookieAction,
  trialCookieSettings,
  trialGroups,
  trialListHint,
  trialPersonName,
  trialPersonNow,
  trialRefreshNeeded,
  trialSwitchWords,
} from '../src/lib/dashboard-trial.ts';
import {
  previewAnswer,
  previewCookieSettings,
  trialAnswer,
} from '../src/lib/dashboard-preview.ts';

// The side-by-side trial of the redesigned dashboard (25 Dec 2026): who sees it, what the browser
// keeps, and that no public page can ever be changed by it.

const TICKET = 'A'.repeat(30) + '_-' + 'b'.repeat(40);
const SRC = new URL('../src/', import.meta.url);
const read = (path) => readFileSync(new URL(path, SRC), 'utf8');

const by = (release, ticket, trial) => {
  const asked = [];
  return resolveDashboardRedesign({
    release: async () => release,
    ticket,
    trial: async (value) => {
      asked.push(value);
      if (trial instanceof Error) throw trial;
      return trial;
    },
  }).then((drawn) => ({ drawn, asked }));
};

test('the switch on: everyone, whatever the ticket says', async () => {
  const on = { dashboardRedesign: true };
  assert.equal((await by(on, undefined)).drawn, 'switch');
  assert.equal((await by(on, TICKET, { on: true })).drawn, 'switch');
  assert.equal((await by(on, TICKET, { on: false })).drawn, 'switch');
});

test('the switch off: only a ticket the API still says yes to, and nobody else is asked about', async () => {
  const off = { dashboardRedesign: false };
  assert.deepEqual(await by(off, undefined), { drawn: null, asked: [] });
  assert.deepEqual(await by(off, TICKET, { on: true }), {
    drawn: 'trial',
    asked: [TICKET],
  });
  for (const answer of [{ on: false }, { on: 'yes' }, null, new Error('503')])
    assert.equal((await by(off, TICKET, answer)).drawn, null);
});

test('the poster switch and public_redesign have no say in it', async () => {
  for (const dashboardPoster of [true, false])
    for (const publicRedesign of [true, false]) {
      const release = {
        dashboardPoster,
        publicRedesign,
        dashboardRedesign: false,
      };
      assert.equal((await by(release, TICKET, { on: true })).drawn, 'trial');
      assert.equal((await by(release, undefined)).drawn, null);
    }
});

test('a release that can’t be read is the switch off, so the trial still works', async () => {
  const drawn = await resolveDashboardRedesign({
    release: async () => {
      throw new Error('timeout');
    },
    ticket: TICKET,
    trial: async () => ({ on: true }),
  });
  assert.equal(drawn, 'trial');
});

test('public pages: only public_redesign, and an older API that sends no such field is off', () => {
  assert.equal(publicRedesignOn({ publicRedesign: true }), true);
  for (const release of [
    { dashboardRedesign: true },
    { publicRedesign: 'true' },
    { publicRedesign: false },
    {},
    null,
    undefined,
    'x',
  ])
    assert.equal(publicRedesignOn(release), false);
});

test('getPublicRedesignOn reads its own field in 1.5 seconds, and never a ticket', () => {
  const api = read('lib/dashboard-redesign-api.ts');
  const from = api.indexOf('const readPublicSwitch');
  assert.ok(from > 0);
  const publicPart = api.slice(from);
  assert.match(publicPart, /publicRedesignOn\(/);
  assert.match(publicPart, /readPublicRelease\(\)/);
  assert.match(
    read('lib/dashboard-poster-switch-api.ts'),
    /readPublicRelease = \(\) =>\s*readData\('\/health\/release', undefined, 1500\)/,
  );
  assert.doesNotMatch(publicPart, /TRIAL|trial\(|getDashboardRedesign/i);
});

test('only pages under /dashboard ask who the dashboard is drawn for; every other page asks the public one', () => {
  const walk = (dir) =>
    readdirSync(new URL(dir, SRC), { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? walk(`${dir}${entry.name}/`)
        : /\.tsx?$/.test(entry.name)
          ? [`${dir}${entry.name}`]
          : [],
    );
  const files = [...walk('app/'), ...walk('components/')];
  const using = (words) => files.filter((file) => words.test(read(file)));
  const dashboard = using(/getDashboardRedesign(On)?\b/);
  assert.ok(dashboard.length > 20);
  for (const file of dashboard) assert.match(file, /^app\/dashboard\//);
  const everywhere = using(/getPublicRedesignOn\b/);
  assert.ok(everywhere.length > 10);
  // One dashboard page asks it too: Button & links shows the card other websites get, as they get it.
  for (const file of everywhere)
    if (file !== 'app/dashboard/developers/button/page.tsx')
      assert.doesNotMatch(file, /^app\/dashboard\//);
  // The cookie's name is spelled out nowhere, and read in one place.
  assert.deepEqual(using(/DASHBOARD_TRIAL_COOKIE|tipme_dashboard_trial/), []);
});

test('the cookie is its own, HttpOnly, and sent only on dashboard addresses', () => {
  const settings = trialCookieSettings('usetipme.xyz');
  assert.deepEqual(settings, {
    ...previewCookieSettings('usetipme.xyz'),
    name: 'tipme_dashboard_trial',
    path: '/dashboard',
  });
  assert.equal(settings.httpOnly, true);
  assert.equal(settings.secure, true);
  assert.equal(trialCookieSettings('localhost:3110').secure, false);
});

const today = { canChoose: false, useNew: false, on: false, ticket: null };
const withTrial = (useNew) => ({
  ...today,
  trial: { useNew, ticket: useNew ? TICKET : null },
});

test('the API’s answer carries a trial only when it is readable; without one it is as before', () => {
  assert.deepEqual(previewAnswer(today), today);
  assert.deepEqual(previewAnswer(withTrial(true)), withTrial(true));
  assert.deepEqual(previewAnswer(withTrial(false)), withTrial(false));
  for (const trial of [null, 'x', {}, { useNew: true }, { useNew: 'yes' }])
    assert.deepEqual(previewAnswer({ ...today, trial }), today);
  assert.deepEqual(trialAnswer({ useNew: true, ticket: TICKET }), {
    useNew: true,
    ticket: TICKET,
  });
  assert.equal(trialAnswer({ useNew: true, ticket: 5 }), null);
});

test('the browser keeps the ticket while they use the new dashboard, and clears one that isn’t theirs', () => {
  assert.equal(trialCookieAction(false, withTrial(true)), 'set');
  assert.equal(trialCookieAction(true, withTrial(true)), 'set');
  // Someone else's ticket in a shared browser, or a choice made on another device: drawn or not.
  assert.equal(trialCookieAction(true, today), 'clear');
  assert.equal(trialCookieAction(true, withTrial(false)), 'clear');
  // Everyone else sends nothing more than they did before.
  assert.equal(trialCookieAction(false, today), 'none');
  assert.equal(trialCookieAction(false, withTrial(false)), 'none');
});

test('the page is drawn again only when it was drawn wrong for this person', () => {
  assert.equal(trialRefreshNeeded(null, withTrial(true)), true);
  assert.equal(trialRefreshNeeded('trial', withTrial(true)), false);
  assert.equal(trialRefreshNeeded('trial', withTrial(false)), true);
  assert.equal(trialRefreshNeeded(null, withTrial(false)), false);
  assert.equal(trialRefreshNeeded('trial', today), true);
  assert.equal(trialRefreshNeeded(null, today), false);
  // On for everyone: nobody is sent back to the old one.
  assert.equal(trialRefreshNeeded('switch', today), false);
});

test('the question card waits until the person’s own dashboard is drawn', () => {
  const answer = (over) => ({
    canChoose: false,
    useNew: false,
    on: false,
    ticket: null,
    feedback: 'easier',
    ...over,
  });
  const mine = { trial: { useNew: true, ticket: TICKET } };
  const drawn = (poster, redesignBy) => ({ poster, redesignBy });
  // A new browser's first load draws the old one, then draws again: a card there would be lost.
  assert.equal(trialCardNow(answer(mine), drawn(false, null)), null);
  assert.equal(trialCardNow(answer(mine), drawn(false, 'trial')), 'easier');
  // The old group, and an older poster ticket still to be cleared.
  assert.equal(trialCardNow(answer(), drawn(false, null)), 'easier');
  assert.equal(trialCardNow(answer(), drawn(true, null)), null);
  assert.equal(trialCardNow(null, drawn(false, null)), null);
  assert.equal(
    trialCardNow(answer({ feedback: undefined }), drawn(false, null)),
    null,
  );
});

test('no two parts of the redesigned dashboard share a class that would restyle the other', () => {
  // Settings once turned Home's "Get ready for your first tip" card on its side.
  const css = read(
    'components/dashboard-redesign/dashboard-redesign-settings.css',
  );
  assert.doesNotMatch(css, /\.dr-setup\b/);
});

test('the toggle says what it does in plain words, whichever dashboard is showing', () => {
  assert.equal(trialSwitchWords(true).label, 'Use the new dashboard');
  assert.equal(trialSwitchWords(false).label, 'Use the new dashboard');
  assert.match(trialSwitchWords(true).hint, /use the old dashboard/);
  assert.match(trialSwitchWords(false).hint, /old dashboard/);
  for (const on of [true, false])
    assert.doesNotMatch(JSON.stringify(trialSwitchWords(on)), /trial|test/i);
});

test('Ops: people by group, with how many are in each', () => {
  const people = [
    { id: '1', group: 'new' },
    { id: '2', group: 'old' },
    { id: '3', group: 'new' },
  ];
  assert.deepEqual(
    trialGroups(people).map((g) => [g.group, g.title, g.people.length]),
    [
      ['new', 'New dashboard: 2 people', 2],
      ['old', 'Old dashboard: 1 person', 1],
    ],
  );
  assert.equal(trialGroups([])[0].title, 'New dashboard: 0 people');
});

test('Ops: two masked addresses that look the same are told apart, never by the address', () => {
  const email = 'a•••@gmail.com';
  const names = [
    { id: '11111111-0000-7000-8000-000000aaaaaa', email, handle: 'ada' },
    { id: '11111111-0000-7000-8000-000000bbbbbb', email, handle: null },
    { id: '11111111-0000-7000-8000-000000cccccc', email, handle: null },
  ].map(trialPersonName);
  assert.deepEqual(names, [
    'a•••@gmail.com (@ada)',
    'a•••@gmail.com (entry …bbbbbb)',
    'a•••@gmail.com (entry …cccccc)',
  ]);
});

test('Ops: what each person is choosing now, or that nobody has that email', () => {
  assert.equal(
    trialPersonNow({ account: false, useNew: null }),
    'No account with this email',
  );
  assert.equal(
    trialPersonNow({ account: true, useNew: true }),
    'Choosing the new dashboard now',
  );
  assert.equal(
    trialPersonNow({ account: true, useNew: false }),
    'Went back to the old dashboard',
  );
  assert.equal(trialPersonNow({ account: true, useNew: null }), null);
});

test('Ops: the list says who sees what, with the switch off and on', () => {
  assert.match(trialListHint(false), /Public pages don’t change/);
  assert.match(trialListHint(false), /verified email/);
  assert.match(trialListHint(true), /everyone sees the redesigned dashboard/);
});
