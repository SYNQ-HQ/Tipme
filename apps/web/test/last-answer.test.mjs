import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createTicketReader, keepLastAnswer } from '../src/lib/last-answer.ts';
import { keepOwnDashboardTickets } from '../src/lib/dashboard-tickets.ts';
import { midTask } from '../src/lib/mid-task.ts';

// A dashboard never changes its look because a check failed, and a page and its frame are always in
// the same one (review of the dashboard trial, 25 Dec 2026).

const reads = (...answers) => {
  const asked = [];
  const read = async (ticket) => {
    asked.push(ticket);
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { asked, read };
};
const LIMITED = new Error('429');

test('a failed switch read keeps the last answer, and the next good one counts', async () => {
  const { read } = reads(LIMITED, { a: 1 }, LIMITED, LIMITED, { a: 2 });
  const ask = keepLastAnswer(read);
  await assert.rejects(ask(), /429/, 'nothing known yet');
  assert.deepEqual(await ask(), { a: 1 });
  assert.deepEqual(await ask(), { a: 1 });
  assert.deepEqual(await ask(), { a: 1 });
  assert.deepEqual(await ask(), { a: 2 });
});

test('a limited, slow or unreadable ticket check never flips the look, either way', async () => {
  const { read } = reads({ on: true }, LIMITED, null, { on: false }, LIMITED, {
    on: true,
  });
  const ask = createTicketReader(read);
  const looks = [];
  for (let i = 0; i < 6; i += 1) looks.push((await ask('t')).on);
  assert.deepEqual(looks, [true, true, true, false, false, true]);
});

test('a ticket never checked here, while the API can’t say: the look it was given for', async () => {
  const { read } = reads({ on: false }, LIMITED);
  const ask = createTicketReader(read);
  assert.equal((await ask('one')).on, false);
  assert.equal((await ask('two')).on, true, 'never another ticket’s answer');
});

test('asks at the same moment share one read; the next asks again, so a move counts at once', async () => {
  const { asked, read } = reads({ on: true }, { on: false });
  const ask = createTicketReader(read);
  const all = await Promise.all([ask('t'), ask('t'), ask('t')]);
  assert.deepEqual(
    all.map((one) => one.on),
    [true, true, true],
  );
  assert.equal(asked.length, 1);
  assert.equal((await ask('t')).on, false);
});

test('mid task: a sheet open or a field in use', () => {
  const page = (found) => ({
    querySelector: (selector) => {
      assert.match(selector, /dialog\[open\]/);
      assert.match(selector, /textarea:focus/);
      // "@username is yours." after a claim is one of these, not a <dialog>.
      assert.match(selector, /\[role="dialog"\]\[aria-modal="true"\]/);
      return found;
    },
  });
  assert.equal(midTask(page({})), true);
  assert.equal(midTask(page(null)), false);
});

test('every dashboard page that picks its look goes through drawnPage', () => {
  const dir = new URL('../src/app/dashboard/', import.meta.url);
  const pages = readdirSync(dir, { recursive: true })
    .filter((path) => path.endsWith('.tsx'))
    .map((path) => [path, readFileSync(new URL(path, dir), 'utf8')])
    .filter(([, source]) => source.includes('getDashboardRedesignOn()'));
  assert.ok(pages.length > 25);
  for (const [path, source] of pages)
    assert.match(source, /export default drawnPage\(\w+\);/, path);
});

test('signing in keeps this person’s own tickets, or none, before their dashboard opens', async () => {
  const real = globalThis.fetch;
  const ticket = 'A'.repeat(60);
  const signIn = async (answer) => {
    const kept = {};
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/v1/me/dashboard-preview')) return answer();
      kept[url] = JSON.parse(init.body).ticket;
      return new Response(null, { status: 200 });
    };
    await keepOwnDashboardTickets();
    return kept;
  };
  const says = (data, status = 200) =>
    new Response(JSON.stringify(status === 200 ? { data } : { error: data }), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  const none = { '/api/dashboard-preview': null, '/api/dashboard-trial': null };
  try {
    // Not on either list, refused, or no answer: whoever used this browser last leaves nothing.
    assert.deepEqual(
      await signIn(() =>
        says({ canChoose: false, useNew: false, on: false, ticket: null }),
      ),
      none,
    );
    assert.deepEqual(
      await signIn(() => says({ code: 'UNAUTHENTICATED' }, 401)),
      none,
    );
    assert.deepEqual(
      await signIn(() => {
        throw new TypeError('offline');
      }),
      none,
    );
    assert.deepEqual(
      await signIn(() =>
        says({
          canChoose: false,
          useNew: false,
          on: false,
          ticket: null,
          trial: { useNew: true, ticket },
        }),
      ),
      { ...none, '/api/dashboard-trial': ticket },
    );
  } finally {
    globalThis.fetch = real;
  }
  const source = readFileSync(
    new URL('../src/components/account/use-email-code.ts', import.meta.url),
    'utf8',
  );
  const kept = source.indexOf('await keepOwnDashboardTickets()');
  assert.ok(kept > 0 && kept < source.indexOf('onSignedIn(result.data)'));
});
