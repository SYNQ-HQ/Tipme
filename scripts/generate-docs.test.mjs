import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { DOC_REGIONS, applyRegions, routesOf } from './generate-docs.mjs';
import {
  ATTEMPT_TRANSITIONS,
  PAYOUT_TRANSITIONS,
  TIP_TRANSITIONS,
} from '../packages/domain/src/state-machines.ts';

// PR-014: the documents PRD §15 asks for before money moves. The facts in them are generated
// from the code (the API's own route table, the domain's own state machines), so these tests
// are what keep them true: a stale document, or a new unreviewed public route, fails here.

const read = (path) => readFileSync(resolve(path), 'utf8');
const openapi = JSON.parse(read('docs/api/openapi.json'));
const routes = routesOf(openapi);

test('the generated parts of the documents are current (pnpm docs:generate rewrites them)', () => {
  for (const [file, regions] of Object.entries(DOC_REGIONS(openapi))) {
    const text = read(file);
    assert.equal(
      applyRegions(text, regions),
      text,
      `${file} is out of date: run pnpm docs:generate`,
    );
  }
});

// Public routes (no session, no token, no signature) that have been reviewed. A new one fails
// the next test until someone decides it is meant to be public and adds it here AND explains it
// in docs/security/access-control.md.
const PUBLIC_REVIEWED = [
  'GET /health',
  'GET /health/backups',
  'GET /health/live',
  'GET /health/payments',
  'GET /health/ready',
  'GET /health/release',
  'POST /v1/auth/code',
  'POST /v1/auth/email-recovery/confirm',
  'POST /v1/auth/email-recovery/propose',
  'POST /v1/auth/email-recovery/start',
  'POST /v1/auth/email/confirm',
  'POST /v1/auth/recover',
  'POST /v1/auth/recover/code',
  'POST /v1/auth/recover/complete',
  'POST /v1/auth/verify',
  // Step 8, fix round 1: an app's logo by its unguessable id, as the consent screen shows it.
  'GET /v1/app-logos/{file}',
  'GET /v1/avatars/{profileId}/{file}',
  // TipMe Giving (Task 8): the giver's page, reads only, no rate limit (cached at the edge).
  // TipMe Giving (Task 12): a giver's receipt, read with the gift's status token like a tip's.
  'GET /v1/gifts/{giftId}/receipt',
  // TipMe Giving (Task 18): a guest starts a gift, like a tip intent; limited per device (§9a).
  'POST /v1/gifts',
  'GET /v1/give/{org}',
  'GET /v1/give/{org}/{a}',
  'GET /v1/give/{org}/{a}/{b}',
  'GET /v1/b/{business}',
  'GET /v1/b/{business}/people',
  'GET /v1/b/{business}/{location}',
  'GET /v1/b/{business}/{location}/{handle}',
  'GET /v1/business-covers/{businessId}/{file}',
  'GET /v1/business-logos/{businessId}/{file}',
  'GET /v1/covers/{profileId}/{file}',
  // TipMe Giving: an organisation's current logo or cover, only while it is verified (Task 3).
  'GET /v1/giving-images/{organisationId}/{kind}/{file}',
  // Page Studio photos: only a crop the published design of a live Pro page uses; never a master.
  'GET /v1/studio-images/{profileId}/{imageId}/{version}/{file}',
  'POST /v1/events',
  'GET /v1/handles/{handle}/availability',
  // Username handover (18 Nov 2026): what a claim link is, before signing in. Code in the body.
  'POST /v1/handles/claim-link/preview',
  'GET /v1/mail/unsubscribe',
  'POST /v1/mail/unsubscribe',
  // Public API step 8: the consent page asks which screen to show; it changes nothing.
  'GET /v1/oauth/authorize/check',
  // Paid Pro (ADR-0015): the monthly price, read only and cached publicly; nothing private.
  'GET /v1/pro/price',
  // Business Pro's monthly price, same read-only shape and public cache as the personal one.
  'GET /v1/pro/business-price',
  // TipMe's fee per plan (owner, 18 Nov 2026), for copy: read only.
  'GET /v1/plan-fees',
  // Public API step 13: approved, live developer notes for the docs' What's new: read only.
  'GET /v1/changelog/developers',
  // The new dashboard's preview (owner, 13 Dec 2026): the web server asks with a signed ticket from
  // its own cookie (it can't read the API's session); answers one boolean, false for any bad ticket.
  'GET /v1/dashboard-preview',
  'GET /v1/dashboard-trial',
  'GET /v1/place-photos/{locationId}/{file}',
  'GET /v1/profiles/{handle}',
  // Campaign pages (Pro): a campaign's headline, description and cover; read-only, no session.
  'GET /v1/profiles/{handle}/campaigns/{slug}',
  'POST /v1/profiles/{handle}/report',
  'GET /v1/qr-art/previews/{file}',
  // Referral links (Task 6): the link redirect and its web helpers, all rate-limited per address. The
  // helpers answer 404 while `referrals` is off; the link still redirects (with no cookie).
  'GET /v1/referrals/config',
  'GET /v1/referrals/r/{code}',
  'POST /v1/referrals/check',
  // Clears the caller's own cookie and the marks of the device whose signals it sends: CSRF-guarded.
  'POST /v1/referrals/forget',
  'POST /v1/referrals/pending',
  'POST /v1/referrals/visit',
  // Invites to get a tip (28 Dec 2026): signed in or not, 404 while `tip_invites` is off, all
  // rate-limited per address (as a keyed hash). An invite's unguessable code, or the secret the
  // maker's browser holds, is the key; the writes are CSRF-guarded.
  'GET /v1/tip-invites',
  'POST /v1/tip-invites',
  'POST /v1/tip-invites/join',
  'POST /v1/tip-invites/open',
  'POST /v1/tip-invites/report',
  'POST /v1/tip-invites/{id}/cancel',
  'POST /v1/tip-invites/{id}/email',
  // A business's accountant (1 Jan 2027, ADR-0028): no account, 404 while `business_pro_extras` is off,
  // all rate-limited per address. The link's random id shows a name and a masked email; the months and
  // files need the cookie a code sent to that email gave. The writes are CSRF-guarded.
  'GET /v1/report-links/{link}',
  'GET /v1/report-links/{link}/report.pdf',
  'POST /v1/report-links/{link}/code',
  'POST /v1/report-links/{link}/open',
  // Public API test mode (step 2): the pretend pay page for test checkouts. Test tables only, 404
  // while developer_test_mode is off, rate-limited per address; the 24-character id is the key.
  'GET /v1/test-checkouts/{id}',
  'POST /v1/test-checkouts/{id}',
  // Public API live checkouts (step 3): TipMe's hosted page. 404 while developer_api is off; the read is
  // rate-limited per address, and Pay as an intent ('intents'), since it runs the tip page's own
  // quote and intent; the 24-character id is the key.
  'GET /v1/hosted-checkouts/{id}',
  'POST /v1/hosted-checkouts/{id}/pay',
  'POST /v1/tip-intents',
  'POST /v1/tip-quotes',
  'POST /v1/vitals',
];

// Public routes that exist only while payments or messages are pretend. They are refused in
// production and are not rate-limited, so a new one must be reviewed as well.
const PRETEND_PUBLIC_REVIEWED = [
  // Own checkout: the pretend payment script. Its calls need the payment's own secret.
  'GET /v1/mock-provider/browser/script.js',
  'GET /v1/mock-provider/browser/frame',
  'POST /v1/mock-provider/browser/read',
  'POST /v1/mock-provider/browser/email',
  'POST /v1/mock-provider/browser/confirm',
  'POST /v1/mock-provider/browser/verify',
  'POST /v1/mock-provider/browser/cancel',
  'GET /v1/dev/inbox',
  'GET /v1/diagnostics/trace-probe/{jobId}',
  // Giving slice 2: the pretend partner's account set-up page, mounted with the pretend checkout.
  'GET /v1/mock-provider/accounts/{reference}',
  'GET /v1/mock-provider/checkout/{reference}',
  'POST /v1/dev/jobs/weekly-report',
  'POST /v1/diagnostics/trace-probe',
  'POST /v1/mock-provider/accounts/{reference}',
  'POST /v1/mock-provider/checkout/{reference}',
];

const SIGNED_PROVIDER_REVIEWED = [
  'POST /v1/webhooks/bachs',
  'POST /v1/webhooks/mail/{provider}',
  'POST /v1/webhooks/mock',
];

test('the pretend-only public routes are exactly the reviewed ones', () => {
  assert.deepEqual(
    routes
      .filter((r) => r.access === 'public' && r.pretendOnly)
      .map((r) => r.key)
      .sort(),
    [...PRETEND_PUBLIC_REVIEWED].sort(),
    'a pretend-only public route was added or removed: review it, then update this list',
  );
});

// CI's changelog routes (changelog plan, Design §3): signed with the changelog secret.
const SIGNED_CI_REVIEWED = [
  'POST /v1/webhooks/changelog/drafts',
  'POST /v1/webhooks/changelog/pending',
  'POST /v1/webhooks/changelog/releases',
];

test('the changelog routes require the CI signature, and are rate-limited', () => {
  const signed = routes.filter((r) => r.access === 'ci-signature');
  assert.deepEqual(
    signed.map((r) => r.key).sort(),
    [...SIGNED_CI_REVIEWED].sort(),
  );
  for (const route of signed)
    assert.equal(route.rateLimit, 'changelog_ingest', route.key);
});

test('payment and mail webhooks require provider signatures', () => {
  assert.deepEqual(
    routes
      .filter((r) => r.access === 'provider-signature')
      .map((r) => r.key)
      .sort(),
    [...SIGNED_PROVIDER_REVIEWED].sort(),
  );
});

test('the public routes are exactly the reviewed ones, and each state-changing one is rate-limited', () => {
  const realPublic = routes.filter(
    (r) => r.access === 'public' && !r.pretendOnly,
  );
  assert.deepEqual(
    realPublic.map((r) => r.key).sort(),
    [...PUBLIC_REVIEWED].sort(),
    'a public route was added or removed: review it, then update this list and the access-control document',
  );
  for (const route of realPublic.filter((r) => r.changesState))
    assert.ok(
      route.rateLimit,
      `${route.key} changes state and is public, so it needs a rate limit`,
    );
});

test('recipient and staff routes are never public, and every state-changing one needs the CSRF check', () => {
  for (const route of routes) {
    if (route.path.startsWith('/v1/me/'))
      assert.equal(route.access, 'recipient', route.key);
    if (route.path.startsWith('/v1/ops/') && route.access !== 'public')
      assert.match(route.access, /^staff/, route.key);
    if (
      ['recipient', 'staff', 'staff-grant'].includes(route.access) &&
      route.changesState
    )
      assert.equal(
        route.csrf,
        true,
        `${route.key} changes state with a session but has no CSRF check`,
      );
  }
  // Nothing under /v1/me or the admin area may be public.
  for (const route of routes.filter((r) => r.access === 'public'))
    assert.ok(
      !/^\/v1\/(me|ops)\//.test(route.path) || route.path === '/v1/ops/me',
      route.key,
    );
});

test('every admin route that needs a grant names its permission, and the document explains each permission', () => {
  const doc = read('docs/security/access-control.md');
  const used = new Set();
  for (const route of routes.filter((r) => r.access === 'staff-grant')) {
    assert.ok(route.permission, `${route.key} needs a permission`);
    for (const permission of [route.permission].flat()) used.add(permission);
  }
  assert.ok(used.size >= 10);
  for (const permission of used)
    assert.ok(
      doc.includes(`\`${permission}\``),
      `${permission} is not explained in access-control.md`,
    );
});

test('state machines: finished states have no way out, every state can be reached, and a paid payout can only be reversed', () => {
  const tables = {
    tip: [TIP_TRANSITIONS, 'DRAFT'],
    attempt: [ATTEMPT_TRANSITIONS, 'CREATED'],
    payout: [PAYOUT_TRANSITIONS, 'REQUESTED'],
  };
  for (const [name, [table, start]] of Object.entries(tables)) {
    const reached = new Set([start]);
    for (const state of reached)
      for (const next of table[state]) reached.add(next);
    assert.deepEqual(
      [...reached].sort(),
      Object.keys(table).sort(),
      `${name}: unreachable state`,
    );
    for (const [state, exits] of Object.entries(table))
      for (const exit of exits)
        assert.ok(
          table[exit] !== undefined,
          `${name}: ${state} → ${exit} is not a state`,
        );
  }
  for (const done of ['SUCCEEDED', 'FAILED', 'CANCELLED'])
    assert.deepEqual(TIP_TRANSITIONS[done], [], done);
  for (const done of ['VERIFIED_SUCCEEDED', 'VERIFIED_FAILED', 'EXPIRED'])
    assert.deepEqual(ATTEMPT_TRANSITIONS[done], [], done);
  assert.deepEqual(PAYOUT_TRANSITIONS.PAID, ['REVERSED']);
  // A success can never be taken back by the tip's own machine (a refund is a separate record).
  assert.ok(!TIP_TRANSITIONS.SUCCEEDED.includes('FAILED'));
  // An unknown attempt may resolve to a known pending checkout or a verified verdict,
  // but it can never return to CREATED and permit another provider write.
  assert.deepEqual([...ATTEMPT_TRANSITIONS.UNKNOWN].sort(), [
    'PENDING',
    'VERIFIED_FAILED',
    'VERIFIED_SUCCEEDED',
  ]);
});

test('the files the documents point to exist', () => {
  const docs = [
    'docs/security/access-control.md',
    'docs/security/threat-model.md',
    'docs/architecture/state-machines.md',
    'docs/quality/test-plan.md',
  ];
  const prefixes = /^(apps|packages|tests|scripts|docs|deploy|\.github)\//;
  for (const doc of docs) {
    assert.ok(existsSync(resolve(doc)), `${doc} is missing`);
    for (const [, ref] of read(doc).matchAll(
      /`([^`\s]+\.[a-z]{2,4})(?::\d+)?`/g,
    )) {
      if (!prefixes.test(ref) || ref.includes('*') || ref.includes('<'))
        continue;
      assert.ok(
        existsSync(resolve(ref)),
        `${doc} points to ${ref}, which does not exist`,
      );
    }
  }
});
