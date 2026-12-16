import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

// deploy/scripts/ship-docs.sh with a stand-in `ssh` that runs the remote command locally, in a fake
// server whose /srv/tipme-edge/docs is a temporary folder.
function stage() {
  const root = mkdtempSync(join(tmpdir(), 'tipme-ship-docs-'));
  const docs = join(root, 'srv-docs');
  const out = join(root, 'out');
  const bin = join(root, 'bin');
  for (const dir of [docs, out, bin]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(out, 'index.html'), '<!doctype html>home');
  writeFileSync(join(out, '404.html'), '<!doctype html>missing');
  writeFileSync(
    join(bin, 'ssh'),
    `#!/usr/bin/env bash
while [[ "$1" == -* ]]; do [[ "$1" == "-i" || "$1" == "-o" ]] && shift; shift; done
echo "ssh $1" >> "$FAKE_LOG"; shift
bash -c "$*"
`,
  );
  chmodSync(join(bin, 'ssh'), 0o755);
  const run = (args) =>
    spawnSync('bash', [resolve('deploy/scripts/ship-docs.sh'), ...args], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        FAKE_LOG: join(root, 'calls.log'),
        PRODUCTION_SSH: 'deploy@production.example.test',
        PRODUCTION_DOCS_HOME: docs,
      },
    });
  return { run, docs, out, root };
}

test('ship-docs refuses anything but a git sha', () => {
  const { run, out, root } = stage();
  const result = run(['latest', out]);
  assert.equal(result.status, 2);
  assert.equal(existsSync(join(root, 'calls.log')), false);
});

test('ship-docs refuses a folder with no docs build', () => {
  const { run, root } = stage();
  const result = run(['abcdef123456', join(root, 'bin')]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /No docs build/);
});

test('ship-docs unpacks the build into its release and points current at it', () => {
  const { run, docs, out } = stage();
  const result = run(['abcdef123456', out]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readlinkSync(join(docs, 'current')), 'releases/abcdef123456');
  assert.equal(
    readFileSync(join(docs, 'current', 'index.html'), 'utf8'),
    '<!doctype html>home',
  );
});

test('ship-docs keeps the three newest releases and switches back and forth cleanly', () => {
  const { run, docs, out } = stage();
  const versions = ['aaaaaaa1', 'bbbbbbb2', 'ccccccc3', 'ddddddd4'];
  versions.forEach((version, i) => {
    assert.equal(run([version, out]).status, 0);
    // Distinct ages, oldest first, whatever the file system's time resolution.
    const at = new Date(Date.now() - (versions.length - i) * 60_000);
    utimesSync(join(docs, 'releases', version), at, at);
  });
  assert.equal(run(['eeeeeee5', out]).status, 0);
  assert.deepEqual(readdirSync(join(docs, 'releases')).sort(), [
    'ccccccc3',
    'ddddddd4',
    'eeeeeee5',
  ]);
  assert.equal(readlinkSync(join(docs, 'current')), 'releases/eeeeeee5');
  // current is a link, never a folder that a later link was moved into.
  assert.equal(existsSync(join(docs, 'current', 'current.tmp')), false);
});

// Re-running the deploy for the build already serving must never take the live folder away.
test('ship-docs for the version already serving leaves the live files in place', () => {
  const { run, docs, out } = stage();
  assert.equal(run(['abcdef123456', out]).status, 0);
  const live = join(docs, 'releases', 'abcdef123456', 'index.html');
  writeFileSync(join(out, 'index.html'), '<!doctype html>rebuilt');
  const again = run(['abcdef123456', out]);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /already serves abcdef123456/);
  assert.equal(readFileSync(live, 'utf8'), '<!doctype html>home');
  assert.equal(readlinkSync(join(docs, 'current')), 'releases/abcdef123456');
});

test('ship-docs replaces an older copy of a version that is not serving', () => {
  const { run, docs, out } = stage();
  assert.equal(run(['abcdef123456', out]).status, 0);
  assert.equal(run(['bbbbbbb2', out]).status, 0);
  writeFileSync(join(out, 'index.html'), '<!doctype html>rebuilt');
  assert.equal(run(['abcdef123456', out]).status, 0);
  assert.equal(readlinkSync(join(docs, 'current')), 'releases/abcdef123456');
  assert.equal(
    readFileSync(join(docs, 'current', 'index.html'), 'utf8'),
    '<!doctype html>rebuilt',
  );
  assert.equal(
    existsSync(join(docs, 'releases', 'abcdef123456.incoming')),
    false,
  );
});

test('ship-docs stops with a clear message when the docs folder is not writable', () => {
  const { run, docs, out } = stage();
  chmodSync(docs, 0o555);
  try {
    const result = run(['abcdef123456', out]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /not writable/);
    assert.match(result.stderr, /mkdir -p .*docs\/releases/);
    assert.equal(existsSync(join(docs, 'current')), false);
  } finally {
    chmodSync(docs, 0o755);
  }
});
