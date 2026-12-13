import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dashboardPosterOn } from '../src/lib/dashboard-poster-switch.ts';

test('the switch is on only when the release says true', () => {
  assert.equal(dashboardPosterOn({ dashboardPoster: true }), true);
});

test('anything unreadable is off', () => {
  for (const value of [{ dashboardPoster: 'true' }, {}, null, undefined, 'x']) {
    assert.equal(dashboardPosterOn(value), false);
  }
});

// Preview emails (owner, 13 Dec 2026): with the switch off, a listed person's own choice decides,
// asked of the API with the ticket from the web's own cookie. Anything unreadable is today's.
const { dashboardPreviewOn, resolveDashboardPoster } =
  await import('../src/lib/dashboard-poster-switch.ts');

test('the preview answer is on only when the API says true', () => {
  assert.equal(dashboardPreviewOn({ on: true }), true);
  for (const value of [{ on: 'true' }, { on: false }, {}, null, 'x'])
    assert.equal(dashboardPreviewOn(value), false);
});

const never = async () => {
  throw new Error('must not be asked');
};

test('switch on: everyone sees the new dashboard, and no ticket is asked about', async () => {
  for (const ticket of [undefined, 'a.b'])
    assert.equal(
      await resolveDashboardPoster({
        release: async () => ({ dashboardPoster: true }),
        ticket,
        preview: never,
      }),
      true,
    );
});

test('switch off with no ticket: today’s dashboard, and the API is not asked', async () => {
  for (const ticket of [undefined, ''])
    assert.equal(
      await resolveDashboardPoster({
        release: async () => ({ dashboardPoster: false }),
        ticket,
        preview: never,
      }),
      false,
    );
});

test('switch off with a ticket: the API’s answer for it decides', async () => {
  const asked = [];
  const answer = (on) => async (ticket) => {
    asked.push(ticket);
    return { on };
  };
  const release = async () => ({ dashboardPoster: false });
  assert.equal(
    await resolveDashboardPoster({
      release,
      ticket: 't.1',
      preview: answer(true),
    }),
    true,
  );
  assert.equal(
    await resolveDashboardPoster({
      release,
      ticket: 't.2',
      preview: answer(false),
    }),
    false,
  );
  assert.deepEqual(asked, ['t.1', 't.2']);
});

test('anything unreadable is today’s dashboard', async () => {
  const fail = async () => {
    throw new Error('down');
  };
  assert.equal(
    await resolveDashboardPoster({
      release: async () => ({ dashboardPoster: false }),
      ticket: 't.1',
      preview: fail,
    }),
    false,
  );
  assert.equal(
    await resolveDashboardPoster({
      release: async () => ({ dashboardPoster: false }),
      ticket: 't.1',
      preview: async () => 'garbage',
    }),
    false,
  );
  // An unreadable release is the switch off: the ticket alone decides (false when it fails too).
  assert.equal(
    await resolveDashboardPoster({
      release: fail,
      ticket: 't.1',
      preview: fail,
    }),
    false,
  );
  assert.equal(
    await resolveDashboardPoster({
      release: fail,
      ticket: undefined,
      preview: never,
    }),
    false,
  );
});
