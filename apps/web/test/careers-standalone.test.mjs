import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

// The self-hosted image runs Next's standalone output (deploy/web.Dockerfile copies
// .next/standalone), which holds only traced files. The role files are read from disk at run time
// (src/lib/careers/roles.ts), so the build must carry them (outputFileTracingIncludes in
// next.config.ts); without them every careers page and the sitemap fail in production.
//
// This checks the real build output, not the config's text (review I-2). Turbo runs the web build
// before its tests (turbo.json: test dependsOn build), so in CI the output is always there; only
// a local run without a build skips, and says so.
const source = new URL('../content/careers/', import.meta.url);
const standalone = new URL('../.next/standalone/', import.meta.url);
const carried = new URL('apps/web/content/careers/', standalone);
const markdown = (dir) =>
  readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .sort();

test('the standalone build carries every role file, as written', (t) => {
  if (!existsSync(standalone)) {
    assert.ok(
      !process.env.CI,
      'apps/web/.next/standalone is missing in CI, where the web build runs before its tests.',
    );
    t.skip(
      'No standalone build here (apps/web/.next/standalone); run `pnpm --filter @tipme/web build` first.',
    );
    return;
  }
  assert.ok(
    existsSync(carried),
    'The standalone build has no apps/web/content/careers folder: check outputFileTracingIncludes in next.config.ts.',
  );
  assert.deepEqual(markdown(carried), markdown(source));
  for (const name of markdown(source))
    assert.equal(
      readFileSync(new URL(name, carried), 'utf8'),
      readFileSync(new URL(name, source), 'utf8'),
      `${name} in the standalone build differs from content/careers: rebuild.`,
    );
});
