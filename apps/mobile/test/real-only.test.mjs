import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// Made-up people are for the tests (test/made-up). None of them, and no way to them, goes in the app.
const app = path.resolve(import.meta.dirname, '..');
const src = path.join(app, 'src');
const files = readdirSync(src, { recursive: true }).filter((file) =>
  /\.(tsx?|json)$/.test(file),
);

test('the app carries no made-up people', () => {
  assert.equal(existsSync(path.join(src, 'demo')), false);
  const found = files.filter((file) =>
    /made-up\/|~\/demo|made up\.|[Tt]his is the demo|Look around/.test(
      readFileSync(path.join(src, file), 'utf8'),
    ),
  );
  assert.deepEqual(found, []);
});

const readConfig = (env) =>
  spawnSync(
    process.execPath,
    ['--input-type=module', '-e', "await import('./app.config.ts')"],
    { cwd: app, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' },
  );
test('no app is built without saying which TipMe it talks to', () => {
  const without = readConfig({});
  assert.notEqual(without.status, 0);
  assert.match(without.stderr, /Set TIPME_API to the address of the TipMe/);
  const withIt = readConfig({ TIPME_API: 'https://api.test' });
  assert.equal(withIt.status, 0, withIt.stderr);
});
