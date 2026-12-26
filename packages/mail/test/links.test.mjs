import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderMail } from '../dist/index.js';
import { CASE_CONTEXTS, mailCases } from './fixtures/mail-cases.mjs';

// The weekly report's only button opened a page that didn't exist (found 25 Dec 2026).
const web = (path) =>
  fileURLToPath(new URL(`../../../apps/web/${path}`, import.meta.url));

/** Whether the website has a page or a route here: a folder by name, else a [parameter] one. */
function leadsSomewhere(folder, parts) {
  if (parts.length === 0)
    return ['page.tsx', 'route.ts'].some((file) =>
      existsSync(join(folder, file)),
    );
  const [part, ...rest] = parts;
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .some(({ name }) => {
      // A (group) is not part of the address.
      if (/^\(.+\)$/.test(name))
        return leadsSomewhere(join(folder, name), parts);
      return (
        (name === part || /^\[\w+\]$/.test(name)) &&
        leadsSomewhere(join(folder, name), rest)
      );
    });
}

test('every link to TipMe in every email opens a page that exists', () => {
  assert.equal(leadsSomewhere(web('src/app'), ['dashboard', 'nowhere']), false);
  const dead = new Set();
  let n = 0;
  // The settings link in the footer is the sender's, so these are read without one.
  const ctx = CASE_CONTEXTS.plain;
  for (const { key, id, data } of mailCases())
    for (const [, href] of renderMail(id, data, ctx).html.matchAll(
      /<a [^>]*href="([^"]+)"/g,
    )) {
      if (!href.startsWith(ctx.webOrigin)) continue;
      // The website draws /@name with app/people/[handle] (next.config).
      const path = new URL(href).pathname.replace(/^\/@/, '/people/');
      n += 1;
      if (!leadsSomewhere(web('src/app'), path.split('/').filter(Boolean)))
        dead.add(`${key}: ${path}`);
    }
  assert.ok(n > 50, `${n} links read`);
  assert.deepEqual([...dead], []);
});
