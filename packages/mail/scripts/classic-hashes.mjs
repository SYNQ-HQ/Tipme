// Froze today's emails (before the poster letter, 16 Dec 2026, origin/dev 91e30787) as sha256
// hashes: test/fixtures/classic-hashes.json. With the dashboard_poster switch off every email must
// still match them byte for byte. Never rerun this to make a failing test pass: a mismatch means
// the switch-off email changed. Run `pnpm --filter @tipme/mail build` first.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { renderMail } from '../dist/index.js';
import { CASE_CONTEXTS, mailCases } from '../test/fixtures/mail-cases.mjs';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const out = {};
for (const { key, id, data } of mailCases())
  for (const [name, ctx] of Object.entries(CASE_CONTEXTS)) {
    const r = renderMail(id, data, ctx);
    out[`${key}@${name}`] = sha(
      JSON.stringify([
        r.subject,
        r.html,
        r.text,
        r.snapshot?.html ?? null,
        r.snapshot?.text ?? null,
      ]),
    );
  }
writeFileSync(
  new URL('../test/fixtures/classic-hashes.json', import.meta.url),
  JSON.stringify(out, null, 2) + '\n',
);
console.log(Object.keys(out).length, 'hashes');
