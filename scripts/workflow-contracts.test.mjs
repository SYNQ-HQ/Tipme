import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const LEVELS = { none: 0, read: 1, write: 2 };

/** The permissions a job declares, by job name, from a workflow's top-level `jobs:` block. */
function jobPermissions(source) {
  const lines = source.split('\n');
  const jobs = new Map();
  let job = null;
  let inPermissions = false;
  for (const line of lines.slice(lines.indexOf('jobs:') + 1)) {
    const name = line.match(/^ {2}([a-zA-Z0-9_-]+):$/);
    if (name) {
      job = name[1];
      jobs.set(job, new Map());
      inPermissions = false;
    } else if (/^ {4}permissions:$/.test(line)) {
      inPermissions = true;
    } else if (inPermissions) {
      const entry = line.match(/^ {6}([a-z-]+): (read|write|none)$/);
      if (entry) jobs.get(job).set(entry[1], entry[2]);
      else if (line.trim() && !line.trim().startsWith('#'))
        inPermissions = false;
    }
  }
  return jobs;
}

// GitHub validates every job of a called workflow before anything starts, even jobs that would be
// skipped, so the caller must grant the highest level any of them asks for.
test('the staging caller grants every permission requested by any job of reusable CI', () => {
  const staging = readFileSync('.github/workflows/deploy-staging.yml', 'utf8');
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  const granted = jobPermissions(staging).get('checks');
  assert.ok(granted?.size, 'the checks job declares its permissions');

  const missing = [];
  for (const [job, requested] of jobPermissions(ci)) {
    for (const [permission, level] of requested) {
      if (LEVELS[granted.get(permission) ?? 'none'] < LEVELS[level])
        missing.push(`${job}: ${permission} ${level}`);
    }
  }

  assert.deepEqual(missing, []);
});

// The website is built in CI and shipped with the API since Vercel paused it (26 Nov 2026). Its
// image bakes in the browser's settings, so each environment builds its own, from its own values.
const step = (source, name) => {
  const start = source.indexOf(`- name: ${name}`);
  assert.ok(start >= 0, `no step "${name}"`);
  const next = source.indexOf('\n      - ', start + 1);
  return source.slice(start, next < 0 ? undefined : next);
};

for (const [file, stack, other] of [
  ['deploy-staging.yml', 'staging', 'production'],
  ['deploy-production.yml', 'production', 'staging'],
]) {
  test(`${file} builds the ${stack} web image with its build args, before shipping`, () => {
    const source = readFileSync(`.github/workflows/${file}`, 'utf8');
    const build = step(source, `Build the web image (${stack})`);
    assert.match(build, /docker build -f deploy\/web\.Dockerfile/);
    assert.match(build, new RegExp(`-t "tipme-web-${stack}:\\$VERSION"`));
    assert.doesNotMatch(source, new RegExp(`tipme-web-${other}`));
    for (const arg of [
      'TIPME_BUILD_VERSION',
      'SITE_URL',
      'SITE_INDEXING',
      'NEXT_PUBLIC_API_ORIGIN',
      'NEXT_PUBLIC_PREVIEW_GATE',
      'NEXT_PUBLIC_SENTRY_DSN',
      'NEXT_PUBLIC_SENTRY_ENVIRONMENT',
      'NEXT_PUBLIC_PRETEND_DELIVERY',
    ])
      assert.match(
        build,
        new RegExp(`--build-arg ${arg}\\b`),
        `${file}: ${arg}`,
      );
    assert.ok(
      source.indexOf(`- name: Build the web image (${stack})`) <
        source.indexOf('- name: Ship and deploy'),
      'built before it ships',
    );
    // Every variable the build reads is listed in the header comment.
    const header = source.slice(0, source.indexOf('\nname:'));
    for (const [, name] of build.matchAll(/vars\.([A-Z0-9_]+)/g))
      assert.match(
        header,
        new RegExp(`\\b${name}\\b`),
        `${file} header: ${name}`,
      );
  });
}

test('production never builds the pretend inbox or the preview gate into its website', () => {
  const build = step(
    readFileSync('.github/workflows/deploy-production.yml', 'utf8'),
    'Build the web image (production)',
  );
  // Fixed blank here, never a variable: on, they open /dev/inbox and send preview credentials.
  assert.match(build, /NEXT_PUBLIC_PRETEND_DELIVERY: ''/);
  assert.match(build, /NEXT_PUBLIC_PREVIEW_GATE: ''/);
});

// PRODUCTION_WEB_URL is documented as the apex (production.md), but the canonical address every
// prerendered page carries is the www host: production's SITE_URL is its own variable, no fallback.
test('production bakes SITE_URL from PRODUCTION_SITE_URL only', () => {
  const build = step(
    readFileSync('.github/workflows/deploy-production.yml', 'utf8'),
    'Build the web image (production)',
  );
  assert.match(build, /SITE_URL: \$\{\{ vars\.PRODUCTION_SITE_URL \}\}/);
  assert.doesNotMatch(build, /SITE_URL: .*PRODUCTION_WEB_URL/);
});

// IndexNow (docs/runbooks/indexnow.md): production bakes its key into the website's image, where
// the proxy serves /<key>.txt once indexing is on. Staging never gets one, so it is never pinged.
test('production bakes INDEXNOW_KEY from PRODUCTION_INDEXNOW_KEY; staging has no key', () => {
  const production = readFileSync(
    '.github/workflows/deploy-production.yml',
    'utf8',
  );
  const build = step(production, 'Build the web image (production)');
  assert.match(
    build,
    /\n {10}INDEXNOW_KEY: \$\{\{ vars\.PRODUCTION_INDEXNOW_KEY \}\}\n/,
  );
  assert.match(build, /--build-arg INDEXNOW_KEY\b/);
  // A variable, not a secret: the key is public by design (anyone can read /<key>.txt).
  assert.doesNotMatch(production, /secrets\.[A-Z_]*INDEXNOW/);
  assert.doesNotMatch(
    readFileSync('.github/workflows/deploy-staging.yml', 'utf8'),
    /INDEXNOW/,
  );
});

test('the web image keeps INDEXNOW_KEY at run time only (the build never reads it)', () => {
  const dockerfile = readFileSync('deploy/web.Dockerfile', 'utf8');
  const runtime = dockerfile.slice(
    dockerfile.indexOf('\nFROM node:24.22.0-alpine AS web'),
  );
  const build = dockerfile.slice(
    0,
    dockerfile.indexOf('\nFROM node:24.22.0-alpine AS web'),
  );
  assert.ok(runtime.length > 0 && build.length > 0);
  assert.match(runtime, /^ARG INDEXNOW_KEY=$/m);
  assert.match(runtime, /\bINDEXNOW_KEY=\$INDEXNOW_KEY\b/);
  assert.doesNotMatch(build, /INDEXNOW_KEY/);
});

test('after a production deploy, IndexNow is told about the sitemap pages, and can never fail the deploy', () => {
  const source = readFileSync(
    '.github/workflows/deploy-production.yml',
    'utf8',
  );
  const name = "- name: 'IndexNow: tell search engines'";
  const at = source.indexOf(name);
  assert.ok(at >= 0, 'no IndexNow step');
  const next = source.indexOf('\n      - ', at + 1);
  const ping = source.slice(at, next);
  assert.match(
    ping,
    /\n {8}if: always\(\) && steps\.ship\.outcome == 'success'\n/,
  );
  assert.match(ping, /\n {8}continue-on-error: true\n/);
  assert.match(ping, /\n {8}timeout-minutes: 2\n/);
  // The same key the image was built with, and the canonical www address (never the apex).
  assert.match(
    ping,
    /\n {10}INDEXNOW_KEY: \$\{\{ vars\.PRODUCTION_INDEXNOW_KEY \}\}\n/,
  );
  assert.match(
    ping,
    /\n {10}SITE_URL: \$\{\{ vars\.PRODUCTION_SITE_URL \}\}\n/,
  );
  assert.match(
    ping,
    /\n {8}run: node scripts\/indexnow-ping\.mjs --site "\$SITE_URL"$/,
  );
  // After the changelog step (which must follow the release check), before the failure steps.
  assert.ok(
    source.indexOf("- name: 'Changelog: what is now live'") < at,
    'after the changelog step',
  );
  assert.ok(at < source.indexOf('- if: failure()'), 'before the failure steps');
  const header = source.slice(0, source.indexOf('\nname:'));
  assert.match(header, /\bPRODUCTION_INDEXNOW_KEY\b/);
});

// The security job: a pull request fails only for what it brings (its own commits), while pushes
// to dev and main, the staging deploy's own run and a weekly schedule scan every branch's whole
// history, as every run did before 8 Dec 2026. A finding names its rule, file and commit.
const ciSource = () => readFileSync('.github/workflows/ci.yml', 'utf8');
const jobBlock = (source, name) =>
  new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z0-9-]+:\\n|$)`).exec(
    source,
  )?.[1] ?? '';
const steps = (block) =>
  block
    .split(/\n(?= {6}- )/)
    .slice(1)
    .map((s) => s.replace(/\n\s*#[^\n]*/g, ''));
const gitleaksSteps = (block) =>
  steps(block).filter((s) => s.includes('zricethezav/gitleaks'));
const IMAGE = /zricethezav\/gitleaks:v[\d.]+@sha256:[0-9a-f]{64}/;

test('every gitleaks scan is pinned, redacted, verbose and reads the repository config', () => {
  const scans = [
    ...gitleaksSteps(jobBlock(ciSource(), 'security')),
    ...gitleaksSteps(readFileSync('.github/workflows/secret-scan.yml', 'utf8')),
  ];
  assert.equal(scans.length, 3);
  const images = new Set(scans.map((s) => IMAGE.exec(s)?.[0]));
  assert.equal(images.size, 1, 'one pinned image everywhere');
  assert.ok([...images][0], 'pinned by digest');
  for (const scan of scans) {
    assert.match(scan, /--config \/repo\/\.gitleaks\.toml/);
    assert.match(scan, /--redact\b/);
    assert.match(scan, /--verbose\b/);
  }
});

test('a pull request scans only its own commits; every other run scans every branch', () => {
  const security = jobBlock(ciSource(), 'security');
  const [pr, full, ...rest] = gitleaksSteps(security);
  assert.deepEqual(rest, []);
  assert.match(pr, /if: github\.event_name == 'pull_request'\n/);
  assert.match(
    pr,
    /BASE_SHA: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/,
  );
  assert.match(
    pr,
    /HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/,
  );
  assert.match(pr, /--log-opts="\$BASE_SHA\.\.\$HEAD_SHA"/);
  assert.doesNotMatch(pr, /--all\b/);
  // The complement of the pull request's condition: push, the staging deploy's call, anything new.
  assert.match(full, /if: github\.event_name != 'pull_request'\n/);
  assert.match(full, /--log-opts=--all\b/);
  // The whole history is fetched: a pull request's range and --all both need it.
  assert.match(security, /fetch-depth: 0/);
});

test('the security job runs on every push to dev and main, even when the tests are reused', () => {
  const security = jobBlock(ciSource(), 'security');
  assert.match(
    security,
    /\n {4}if: github\.event_name == 'push' \|\| needs\.changes\.outputs\.reused != 'true'\n/,
  );
  assert.match(security, /pnpm audit --prod --audit-level=high\n/);
});

test('a weekly workflow scans every branch and runs nothing else', () => {
  const source = readFileSync('.github/workflows/secret-scan.yml', 'utf8');
  assert.match(
    source,
    /\non:\n {2}schedule:\n {4}- cron: '[^']+'(?: +#[^\n]*)?\n/,
  );
  assert.match(source, /\n {2}workflow_dispatch:\n/);
  assert.match(source, /\npermissions:\n {2}contents: read\n/);
  const jobs = [
    ...source
      .slice(source.indexOf('\njobs:\n'))
      .matchAll(/^ {2}([a-z0-9-]+):$/gm),
  ].map((m) => m[1]);
  assert.deepEqual(jobs, ['gitleaks']);
  const [scan, ...rest] = gitleaksSteps(jobBlock(source, 'gitleaks'));
  assert.deepEqual(rest, []);
  assert.match(scan, /--log-opts=--all\b/);
  assert.doesNotMatch(scan, /\n {8}if:/);
  assert.match(jobBlock(source, 'gitleaks'), /fetch-depth: 0/);
});
