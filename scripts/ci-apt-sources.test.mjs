import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// On 10 Dec some GitHub ubuntu-26.04 runners (image 20261207.23.1) had no working Ubuntu source: apt
// fetched only packages.microsoft.com, so `playwright install --with-deps` could not find its font
// packages (apt exit 100). Other runners of the same image list the archive only through a mirror
// list (`mirror+file:/etc/apt/apt-mirrors.txt`). The script adds a direct archive source unless one
// is already listed, so the install works either way.

const SCRIPT = 'scripts/ci-apt-sources.sh';

/** A fake runner: its apt folder, os-release and keyring, with `sudo` replaced by nothing. */
function runner({ sources = {}, keyring = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'apt-sources-'));
  const apt = join(root, 'etc/apt');
  mkdirSync(join(apt, 'sources.list.d'), { recursive: true });
  for (const [name, text] of Object.entries(sources))
    writeFileSync(join(apt, name), text);
  writeFileSync(
    join(root, 'os-release'),
    'NAME="Ubuntu"\nVERSION_ID="26.04"\nVERSION_CODENAME=resolute\nID=ubuntu\n',
  );
  const keyringFile = join(root, 'ubuntu-archive-keyring.gpg');
  if (keyring) writeFileSync(keyringFile, 'key');
  const run = () =>
    execFileSync('bash', [SCRIPT], {
      env: {
        ...process.env,
        APT_ETC: apt,
        OS_RELEASE: join(root, 'os-release'),
        UBUNTU_KEYRING: keyringFile,
        SUDO: '',
        APT_UPDATE: 'true',
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  return { apt, keyringFile, run };
}

test('a runner with no Ubuntu archive source gets main and universe for its release', () => {
  const { apt, keyringFile, run } = runner({
    sources: {
      'sources.list.d/microsoft-prod.list':
        'deb [arch=amd64] https://packages.microsoft.com/ubuntu/26.04/prod resolute main\n',
    },
  });
  const said = run();
  const written = readFileSync(
    join(apt, 'sources.list.d/ubuntu-archive.sources'),
    'utf8',
  );
  assert.match(
    written,
    /^Suites: resolute resolute-updates resolute-backports$/m,
  );
  assert.match(written, /^Suites: resolute-security$/m);
  assert.match(written, /^Components: main universe restricted multiverse$/m);
  assert.match(written, new RegExp(`^Signed-By: ${keyringFile}$`, 'm'));
  assert.match(said, /no direct Ubuntu archive source/);
});

test('a runner that lists the archive only through a mirror list still gets the direct source', () => {
  const { apt, run } = runner({
    sources: {
      'sources.list.d/ubuntu.sources':
        'Types: deb\nURIs: mirror+file:/etc/apt/apt-mirrors.txt\nSuites: resolute resolute-updates\nComponents: main universe\n',
    },
  });
  run();
  assert.match(
    readFileSync(join(apt, 'sources.list.d/ubuntu-archive.sources'), 'utf8'),
    /^URIs: http:\/\/azure\.archive\.ubuntu\.com\/ubuntu\/$/m,
  );
});

test('a runner that already lists the archive directly (deb822 or a list file) is left alone', () => {
  for (const sources of [
    {
      'sources.list.d/ubuntu.sources':
        'Types: deb\nURIs: http://azure.archive.ubuntu.com/ubuntu/\nSuites: resolute\nComponents: main universe\n',
    },
    {
      'sources.list':
        'deb http://archive.ubuntu.com/ubuntu resolute main universe\n',
    },
  ]) {
    const { apt, run } = runner({ sources });
    run();
    assert.deepEqual(
      readdirSync(join(apt, 'sources.list.d')).filter(
        (name) => name === 'ubuntu-archive.sources',
      ),
      [],
    );
  }
});

test('with no Ubuntu keyring it stops with a plain message instead of trusting unsigned packages', () => {
  const { run } = runner({ keyring: false });
  assert.throws(run, (error) => {
    assert.match(String(error.stderr), /keyring/);
    return true;
  });
});

test('every browser install with system packages checks the apt sources first', () => {
  const files = [
    '.github/actions/e2e-setup/action.yml',
    '.github/workflows/deploy-staging.yml',
    '.github/workflows/deploy-production.yml',
  ];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const install = text.indexOf('playwright install --with-deps');
    assert.ok(install > 0, `${file} installs the browser with its packages`);
    const check = text.indexOf('scripts/ci-apt-sources.sh');
    assert.ok(
      check > 0 && check < install,
      `${file} runs scripts/ci-apt-sources.sh before the browser install`,
    );
  }
});
