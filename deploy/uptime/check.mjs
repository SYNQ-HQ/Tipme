/**
 * The outside check, one tick a minute. It runs away from our server (see worker.mjs), so it can
 * still speak when the server cannot. Everything here is plain logic: the caller passes the clock,
 * the network and the saved state in, and saves the state that comes back.
 */
export const SITES = [
  { id: 'website', name: 'Website', url: 'https://www.usetipme.xyz' },
  { id: 'app-api', name: 'App API', url: 'https://api.usetipme.xyz/health' },
  {
    id: 'developer-api',
    name: 'Developer API',
    url: 'https://open.usetipme.xyz/health',
  },
  {
    id: 'developer-docs',
    name: 'Developer docs',
    url: 'https://docs.usetipme.xyz',
  },
];
/** 200 only while a copy of the App API reaches its database and queue. */
export const READY_URL = 'https://api.usetipme.xyz/health/ready';
/**
 * `stale`: live payments are on and the workers have written nothing for over 45 minutes.
 * `queueMemoryHigh`: the job queue is over three quarters full (left out by an older App API).
 */
export const WORKERS_URL = 'https://api.usetipme.xyz/health/payments';

const MINUTE = 60_000;
const TIMEOUT_MS = 10_000;
const RETRY_AFTER_MS = 5_000;
/** One bad minute can be the network between us and the server; two in a row is an outage. */
const MINUTES_TO_CONFIRM = 2;
/** No answer about the workers is not proof that they stopped, so it waits longer. */
const MINUTES_UNANSWERED = 10;
/** A queue fills over days, so a short peak is not worth a message. */
const MINUTES_QUEUE_FULL = 5;
const STATUS_REFRESH_MS = 5 * MINUTE;
const STATUS_DISPATCH_URL =
  'https://api.github.com/repos/SYNQ-HQ/status/actions/workflows/uptime.yml/dispatches';
/** Authenticator codes change every 30 s, and neighbours are accepted: past this they start failing. */
export const CLOCK_LIMIT_MS = 45_000;

const EMPTY = {
  sites: {},
  behind: {},
  clock: { bad: 0, alerted: false },
  statusRefreshedAt: 0,
  unsent: [],
  greeted: '',
};
const FINE = { bad: 0, since: null, alerted: false };

const minutes = (ms) => {
  const n = Math.max(1, Math.round(ms / MINUTE));
  return `${n} ${n === 1 ? 'minute' : 'minutes'}`;
};

const list = (names) =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

async function ask(site, fetchImpl) {
  try {
    const res = await fetchImpl(site.url, {
      headers: {
        'user-agent': 'tipme-uptime-check',
        'cache-control': 'no-cache',
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    let body = null;
    if (site.json && res.ok) body = await res.json();
    else await res.body?.cancel();
    return { up: res.ok, date: res.headers.get('date'), body };
  } catch {
    return { up: false, date: null, body: null };
  }
}

async function post(url, body, headers, fetchImpl) {
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await res.body?.cancel();
    if (!res.ok) console.error(`${new URL(url).host} answered ${res.status}`);
    return res.ok;
  } catch {
    console.error(`${new URL(url).host} did not answer`);
    return false;
  }
}

export async function tick({ state, now, env, fetchImpl, wait }) {
  // Over EMPTY: the saved state may come from an earlier version of this check.
  const next = structuredClone({ ...EMPTY, ...state });

  // Proves the Slack link works on the day it is set, not on the day something breaks. Said again
  // when what it looks at changes, so whoever put a new version online sees that it runs.
  const greeting = `🟢 The outside check is on. Every minute it looks at ${list(SITES.map((s) => s.name))}, and at the App API's database, queue and background workers.`;
  if (env.SLACK_WEBHOOK_URL && next.greeted !== greeting) {
    next.greeted = greeting;
    next.unsent.push(greeting);
  }

  const asked = [
    ...SITES,
    { url: READY_URL },
    { url: WORKERS_URL, json: true },
  ];
  let answers = await Promise.all(asked.map((site) => ask(site, fetchImpl)));
  if (answers.some((a) => !a.up)) {
    await wait(RETRY_AFTER_MS);
    answers = await Promise.all(
      answers.map((a, i) => (a.up ? a : ask(asked[i], fetchImpl))),
    );
  }

  const wentDown = [];
  const cameBack = [];
  SITES.forEach((site, i) => {
    const s = next.sites[site.id] ?? {
      failed: 0,
      downSince: null,
      alerted: false,
    };
    if (answers[i].up) {
      if (s.alerted)
        cameBack.push({ name: site.name, for: minutes(now - s.downSince) });
      next.sites[site.id] = { failed: 0, downSince: null, alerted: false };
      return;
    }
    s.failed += 1;
    s.downSince ??= now;
    if (s.failed >= MINUTES_TO_CONFIRM && !s.alerted) {
      s.alerted = true;
      wentDown.push(site.name);
    }
    next.sites[site.id] = s;
  });

  if (wentDown.length)
    next.unsent.push(
      `🔴 ${list(wentDown)} ${wentDown.length > 1 ? 'are' : 'is'} down: ${MINUTES_TO_CONFIRM} checks in a row failed, a minute apart.`,
    );
  if (cameBack.length)
    next.unsent.push(
      cameBack.map((s) => `🟢 ${s.name} is back after ${s.for}.`).join('\n'),
    );

  // While the App API itself is down these can't be asked: that alert is the one to act on.
  if (answers[SITES.findIndex((s) => s.id === 'app-api')].up)
    checkBehind(next, answers[SITES.length], answers[SITES.length + 1], now);

  checkClock(next, answers, now);

  // Kept until Slack takes them, so an alert raised while Slack is failing is late, not lost.
  while (next.unsent.length && env.SLACK_WEBHOOK_URL) {
    if (
      !(await post(
        env.SLACK_WEBHOOK_URL,
        { text: next.unsent[0] },
        {},
        fetchImpl,
      ))
    )
      break;
    next.unsent.shift();
  }

  const changed = wentDown.length > 0 || cameBack.length > 0;
  if (
    env.STATUS_DISPATCH_TOKEN &&
    (changed || now - next.statusRefreshedAt >= STATUS_REFRESH_MS)
  ) {
    const ok = await post(
      STATUS_DISPATCH_URL,
      { ref: 'master' },
      {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${env.STATUS_DISPATCH_TOKEN}`,
        'user-agent': 'tipme-uptime-check',
      },
      fetchImpl,
    );
    if (ok) next.statusRefreshedAt = now;
  }
  return next;
}

/** What stands behind the App API: its database and queue, then the background workers. */
function checkBehind(next, ready, workers, now) {
  follow(next, 'ready', !ready.up, MINUTES_TO_CONFIRM, now, {
    bad: `🔴 The App API cannot reach its database or queue: ${MINUTES_TO_CONFIRM} checks in a row failed, a minute apart.`,
    fine: (lasted) =>
      `🟢 The App API reaches its database and queue again after ${lasted}.`,
  });
  const stale = workers.body?.data?.stale;
  const answered = typeof stale === 'boolean';
  follow(next, 'workersUnanswered', !answered, MINUTES_UNANSWERED, now, {
    bad: `🟠 The outside check cannot tell whether the background workers are running: no answer about them for ${MINUTES_UNANSWERED} minutes.`,
    fine: () => '🟢 The outside check can check the background workers again.',
  });
  // No answer changes nothing here: it is neither a stop nor a return.
  if (answered)
    follow(next, 'workers', stale, MINUTES_TO_CONFIRM, now, {
      bad: '🔴 The background workers have stopped: nothing from them for over 45 minutes. Withdrawals, emails and payment checks are waiting.',
      fine: () => '🟢 The background workers are running again.',
    });
  const filling = workers.body?.data?.queueMemoryHigh;
  if (typeof filling === 'boolean')
    follow(next, 'queue', filling, MINUTES_QUEUE_FULL, now, {
      bad: '🟠 The job queue is over three quarters full. When it is full, tips, withdrawals and emails stop. Follow "Redis memory" in the production runbook.',
      fine: () => '🟢 The job queue has room again.',
    });
}

/** Counts bad minutes in a row; speaks once when there are enough, and once when it is over. */
function follow(next, key, bad, minutesToConfirm, now, words) {
  const s = next.behind[key] ?? { ...FINE };
  if (!bad) {
    if (s.alerted) next.unsent.push(words.fine(minutes(now - s.since)));
    next.behind[key] = { ...FINE };
    return;
  }
  s.bad += 1;
  s.since ??= now;
  if (s.bad >= minutesToConfirm && !s.alerted) {
    s.alerted = true;
    next.unsent.push(words.bad);
  }
  next.behind[key] = s;
}

/** All four run on one server, so the first dated answer from it tells us its clock. */
function checkClock(next, answers, now) {
  const date = answers.find((a) => a.up && a.date)?.date;
  const off = date ? Date.parse(date) - now : NaN;
  if (Number.isNaN(off)) return;
  if (Math.abs(off) <= CLOCK_LIMIT_MS) {
    if (next.clock.alerted)
      next.unsent.push('🟢 The server clock is right again.');
    next.clock = { bad: 0, alerted: false };
    return;
  }
  next.clock.bad += 1;
  if (next.clock.bad >= MINUTES_TO_CONFIRM && !next.clock.alerted) {
    next.clock.alerted = true;
    next.unsent.push(
      `🟠 The server clock is ${minutes(Math.abs(off))} ${off < 0 ? 'slow' : 'fast'}. Authenticator codes will be refused until it is set right.`,
    );
  }
}
