import { defineConfig, devices } from '@playwright/test';
import {
  API_ORIGIN,
  E2E_AUTH_CODE_SECRET,
  E2E_MAIL_SEAL_KEY,
  E2E_OPS_TOTP_KEY,
  E2E_REVALIDATE_SECRET,
  E2E_SITEVERIFY_PORT,
  LANE,
  WEB_ORIGIN,
  stackEnv,
} from './tests/e2e/stack';

/*
 * The browser engine. Chromium unless E2E_BROWSER=webkit (Safari's engine), which the nightly WebKit
 * job sets (.github/workflows/webkit-nightly.yml); pull request CI never does. WebKit swaps every
 * project for a twin of the same name, not extra projects beside them: specs branch on
 * `project.name === 'mobile'`, and the shard timings are keyed by project, so both keep working. The
 * phone is a real iPhone profile (393 wide, touch, iOS user agent): most TipMe supporters tip from
 * one. Anything else is refused, so a typo can't quietly run Chromium.
 */
const BROWSER = process.env.E2E_BROWSER || 'chromium';
if (BROWSER !== 'chromium' && BROWSER !== 'webkit')
  throw new Error(`E2E_BROWSER must be chromium or webkit, not "${BROWSER}".`);
const webkit = BROWSER === 'webkit';
const desktopDevice = webkit
  ? devices['Desktop Safari']
  : devices['Desktop Chrome'];
const phoneDevice = webkit
  ? devices['iPhone 15']
  : { ...devices['Desktop Chrome'], viewport: { width: 360, height: 800 } };
const metadata = { browser: BROWSER };
/*
 * WebKit on GitHub's runners takes up to twice as long as Chromium (the first nightly: a sign-up,
 * a staff sign-in and a few steps ran past 30 s), so its projects get twice Playwright's 30 s per
 * test. Chromium keeps the default.
 */
const slower = webkit ? { timeout: 60_000 } : {};

/*
 * On a Mac the API runs under a test-services lease (scripts/test-services.mjs,
 * docs/runbooks/test-services.md): it starts Docker's postgres and redis if they were stopped for
 * being idle, and keeps them up for as long as the API runs. CI keeps the plain command: it has its
 * own service containers.
 */
const underLease = (command: string) =>
  process.env.CI
    ? command
    : `node ../../scripts/test-services.mjs with -- ${command}`;

const env = (extra: Record<string, string>) => ({
  PATH: process.env.PATH ?? '',
  ...stackEnv,
  ...extra,
});

export default defineConfig({
  testDir: './tests/e2e',
  // The @alone stage runs after the suite in the same job (scripts/run-e2e.mjs), and Playwright
  // empties its output folder when it starts: in a folder of its own, it leaves the suite's failure
  // screenshots for CI to upload.
  outputDir: process.env.E2E_ALONE
    ? `./${LANE.outputDir}/alone`
    : `./${LANE.outputDir}`,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // The shard reporter deals a --shard run's tests by recorded time and writes the ledger
  // scripts/run-e2e.mjs checks; without --shard it only writes the ledger.
  reporter: [['list'], ['./scripts/ci-shard-reporter.mjs']],
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL: WEB_ORIGIN,
    trace: 'retain-on-failure',
    colorScheme: 'light',
    locale: 'en-NG',
    timezoneId: 'Africa/Lagos',
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
  },
  // One pass at desktop width. Tests tagged @mobile also run at 360px.
  // Reflow at 320px is asserted inside those tests, so the suite is not run twice.
  //
  // @alone tests remove every other staff member, and some change the global switch, so nothing may
  // run beside them. A project that depends on the others would stop --shard splitting those, so
  // they are a separate run: E2E_ALONE=1, as `pnpm test:e2e` does (scripts/run-e2e.mjs).
  projects: process.env.E2E_ALONE
    ? [
        {
          name: 'desktop-alone',
          grep: /@alone/,
          fullyParallel: false,
          workers: 1,
          metadata,
          ...slower,
          use: { ...desktopDevice },
        },
      ]
    : [
        {
          name: 'desktop',
          grepInvert: /@mobile|@alone/,
          metadata,
          ...slower,
          use: { ...desktopDevice },
        },
        {
          name: 'mobile',
          grep: /@mobile/,
          metadata,
          ...slower,
          use: { ...phoneDevice },
        },
      ],
  webServer: [
    {
      // Built by test:e2e with NEXT_PUBLIC_API_ORIGIN pointing at the API below.
      // Next prints Ready and then never answers the homepage request Playwright
      // uses as a health check, so wait until the port accepts a connection.
      command: `pnpm --filter @tipme/web start --port ${LANE.webPort}`,
      port: LANE.webPort,
      stdout: 'pipe',
      timeout: 300_000,
      env: {
        PATH: process.env.PATH ?? '',
        API_INTERNAL_ORIGIN: API_ORIGIN,
        WEB_REVALIDATE_SECRET: E2E_REVALIDATE_SECRET,
        // The pilot notice must stay hidden on this pretend-provider stack even when the setting
        // is on (tests/e2e/pilot-notice.spec.ts), so every e2e run sets it.
        PILOT_NOTICE: 'on',
        // Lets a test draw the redesigned dashboard in its own browser with the tm-redesign cookie
        // (lib/dashboard-redesign.ts); the redesign switches are shared by the whole lane.
        DASHBOARD_REDESIGN_PREVIEW: '1',
      },
      reuseExistingServer: false,
    },
    {
      command: underLease('node --import ./dist/instrument.js dist/main.js'),
      cwd: './apps/api',
      url: `${API_ORIGIN}/health/ready`,
      stdout: 'pipe',
      reuseExistingServer: false,
      timeout: 300_000,
      env: env({
        HOST: '127.0.0.1',
        PORT: String(LANE.apiPort),
        WEB_ORIGIN,
        STATUS_TOKEN_SECRET: 'e2e-only-status-token-secret-32-characters',
        AUTH_CODE_SECRET: E2E_AUTH_CODE_SECRET,
        WEB_REVALIDATE_SECRET: E2E_REVALIDATE_SECRET,
        OPS_TOTP_KEY: E2E_OPS_TOTP_KEY,
        MAIL_SEAL_KEY: E2E_MAIL_SEAL_KEY,
        MAIL_DEFAULT_PROVIDER: 'mock',
        RATE_LIMIT_AUTH_PER_HOUR: '10000',
        RATE_LIMIT_SIGN_IN_CODES_PER_HOUR: '1000',
        RATE_LIMIT_HANDLES_PER_MIN: '10000',
        // Every test tips from 127.0.0.1; the limiter itself is covered by integration tests.
        RATE_LIMIT_QUOTES_PER_MIN: '10000',
        RATE_LIMIT_INTENTS_PER_MIN: '10000',
        RATE_LIMIT_ANALYTICS_PER_MIN: '10000',
        RATE_LIMIT_REPORTS_PER_HOUR: '10000',
        RATE_LIMIT_USERNAME_CLAIMS_PER_HOUR: '10000',
        RATE_LIMIT_QR_ART_PER_HOUR: '10000',
        // Every photo, cover and logo upload and every cover-design save comes from 127.0.0.1, and CI
        // runs a changed spec five times; both limits are covered by
        // tests/integration/avatars-limit.test.mjs.
        RATE_LIMIT_AVATARS_PER_HOUR: '10000',
        RATE_LIMIT_COVER_DESIGNS_PER_HOUR: '10000',
        // Every Studio save, publish and discard comes from 127.0.0.1 too (a burn-in passes 60 a
        // minute); the limit is covered by tests/integration/studio-discard-limit.test.mjs.
        RATE_LIMIT_STUDIO_DRAFTS_PER_MIN: '10000',
        LIVE_UPDATES_ENABLED: 'true',
        // The bot check on sign-in codes: made-up keys and a pretend Cloudflare. Unused while the
        // sign_in_bot_check switch is off, which only sign-in-check.spec.ts (@alone) changes.
        TURNSTILE_SITE_KEY: 'e2e-site-key',
        TURNSTILE_SECRET_KEY: 'e2e-secret-key',
        TURNSTILE_VERIFY_URL: `http://127.0.0.1:${E2E_SITEVERIFY_PORT}/siteverify`,
        // TipMe for businesses: the e2e stack tests it on (it is off by default everywhere else).
        BUSINESS_ENABLED: 'true',
        // TipMe Giving: the e2e stack tests it on (built in plan Task 20; off by default everywhere else).
        GIVING: 'on',
        // You collect for Giving (slice 1): only organisations registered through the UI, or seeded
        // with `route: 'collect'`, use it; seeded organisations stay on the direct route.
        GIVING_COLLECT: 'on',
        // Business release 2 (R2-C1's share agreement, R2-B's Money section: only shares fill a
        // business's own balance), also off by default everywhere else.
        BUSINESS_SHARES_ENABLED: 'true',
        // Business sign-up (Phase D): the "Get tipped" / "For businesses" fork, a business with no
        // page, and the account-menu switcher. Seeds the business_signup switch on the lane's fresh
        // database, as the lines above seed theirs; off by default everywhere else.
        BUSINESS_SIGNUP_ENABLED: 'true',
        // Paid Pro (ADR-0015): buying a month on pretend money, off by default everywhere else.
        // tests/e2e/pro-buy.spec.ts answers the price read itself to show the "off" state.
        PRO_BILLING_ENABLED: 'true',
        // Campaign pages (Pro): seeds the campaign_pages switch on the lane's fresh database; off by
        // default everywhere else.
        CAMPAIGN_PAGES_ENABLED: 'true',
        // Page Studio (Pro): seeds the page_studio switch on the lane's fresh database, so the Studio
        // routes answer in the e2e stack; off by default everywhere else, and in no deploy file.
        PAGE_STUDIO_ENABLED: 'true',
        // Staff "Refund tip" (owner, 14 Nov 2026): seeds the tip_refunds switch on the lane's fresh
        // database; off by default everywhere else, and in no deploy file.
        TIP_REFUNDS: 'on',
        // Referral links (spec 2026-12-08-referral-links-design): seeds the referrals switch on the lane's
        // fresh database; off by default everywhere else. Device matching stays off here: every test
        // runs the same Chromium, so one test's device mark would credit another's sign-up.
        REFERRALS: 'on',
        RATE_LIMIT_BUSINESS_PUBLIC_PER_MIN: '10000',
        RATE_LIMIT_BUSINESS_NOTE_PER_HOUR: '10000',
        // Every page opens a stream from 127.0.0.1.
        RATE_LIMIT_LIVE_CONNECT_PER_MIN: '10000',
        // Every poster page a test opens (tests/e2e/poster-preview.ts) checks its preview ticket
        // from the web server's one address; the limit is the API's own (300 a minute).
        RATE_LIMIT_DASHBOARD_PREVIEW_PER_MIN: '10000',
        RATE_LIMIT_DASHBOARD_TRIAL_PER_MIN: '10000',
        // The test pay page's routes: every read and press comes from 127.0.0.1, and CI runs a
        // changed spec five times at once; the limiter is covered by test-checkout-page.test.mjs.
        RATE_LIMIT_TEST_CHECKOUTS_PER_MIN: '10000',
        // The Get paid card now checks a name on its own, so many tests check from 127.0.0.1.
        // The 10-a-day limit per person still applies (every test is a new person).
        RATE_LIMIT_BANK_RESOLVE_PER_HOUR: '10000',
        // Per-provider balances: a second, test-only pretend provider that only pays out, so a
        // balance held in two places can be withdrawn (tests/e2e/withdraw-split.spec.ts).
        PAYMENT_WITHDRAW_ONLY_PROVIDERS: 'mock_alt',
      }),
    },
    {
      command: 'node --import ./dist/instrument.js dist/main.js',
      cwd: './apps/worker',
      wait: { stdout: /worker\.started/ },
      stdout: 'pipe',
      reuseExistingServer: false,
      timeout: 300_000,
      env: env({
        LOG_LEVEL: 'info',
        MAIL_SEAL_KEY: E2E_MAIL_SEAL_KEY,
        // As in production: a Pro purchase the worker's reconcile confirms first (it may beat the
        // webhook) refreshes the cached public page at once, instead of up to 30 s later.
        WEB_ORIGIN,
        WEB_REVALIDATE_SECRET: E2E_REVALIDATE_SECRET,
        RECONCILE_INTERVAL_MS: '500',
        RECONCILE_MIN_AGE_MS: '0',
        // The same providers as the API (per-provider balances): mock_alt pays out its parts.
        PAYMENT_WITHDRAW_ONLY_PROVIDERS: 'mock_alt',
      }),
    },
  ],
});
