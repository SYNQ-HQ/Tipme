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

const MINUTE = 60_000;
const TIMEOUT_MS = 10_000;
const RETRY_AFTER_MS = 5_000;
/** One bad minute can be the network between us and the server; two in a row is an outage. */
const MINUTES_TO_CONFIRM = 2;
const STATUS_REFRESH_MS = 5 * MINUTE;
const STATUS_DISPATCH_URL =
  'https://api.github.com/repos/SYNQ-HQ/status/actions/workflows/uptime.yml/dispatches';
/** Authenticator codes change every 30 s, and neighbours are accepted: past this they start failing. */
export const CLOCK_LIMIT_MS = 45_000;

const EMPTY = {
  sites: {},
  clock: { bad: 0, alerted: false },
  statusRefreshedAt: 0,
  unsent: [],
  greeted: false,
};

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
    await res.body?.cancel();
    return { up: res.ok, date: res.headers.get('date') };
  } catch {
    return { up: false, date: null };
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
  const next = structuredClone(state ?? EMPTY);

  // Proves the Slack link works on the day it is set, not on the day something breaks.
  if (env.SLACK_WEBHOOK_URL && !next.greeted) {
    next.greeted = true;
    next.unsent.push(
      `🟢 The outside check is on. It looks at ${list(SITES.map((s) => s.name))} every minute.`,
    );
  }

  let answers = await Promise.all(SITES.map((site) => ask(site, fetchImpl)));
  if (answers.some((a) => !a.up)) {
    await wait(RETRY_AFTER_MS);
    answers = await Promise.all(
      answers.map((a, i) => (a.up ? a : ask(SITES[i], fetchImpl))),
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
