# AGENTS.md — browser (e2e) tests

Rules for `tests/e2e`. They come from failures that passed on a Mac and failed in CI, or passed alone and
failed beside other tests.

## Writing tests

- **Scope text to a region.** Find text inside a role or region (alert, card, dialog, `main`, `nav`), never
  page-wide words that shared data could repeat.
- **Never assume a shared list is empty.** Other tests write to the same database at the same time. Look
  for your own row (your identity, handle or email), not for "the first row" or a count.
- **Wait for end states, not clicks.** After an action, wait for its result (URL, element, text). A click
  returning proves nothing. `signInWithEmail` returns only once signed in (or once the code is refused).
- **Hold network answers to avoid timer races.** When a test needs an in-between state (busy, retrying, a
  toast that times out), `page.route` the request and answer it when the test is ready, rather than
  hoping a timer hasn't fired yet.
- **Live updates.** Any test routing `**/v1/me/**` must answer `/v1/me/events` with 204, and any test
  routing `**/v1/ops/**` must answer `/v1/ops/events` with 204.
- **Measure layout with `document.documentElement.clientWidth`, never `innerWidth`.** Linux Chromium
  has a scrollbar gutter that `innerWidth` includes and a Mac doesn't, so an `innerWidth` check passes on a
  Mac and fails in CI.
- **The poster design: per browser, never the global switch.** `posterOn(context)` (`poster-preview.ts`)
  shows the `dashboard_poster` design in one browser through a preview ticket, so the test runs beside
  the others, not `@alone`. Flip the real switch (`poster-switch.ts`) only in a test of the switch itself.
- **Use the lane.** Set `E2E_LANE` in a worktree ([lanes](../../docs/runbooks/e2e-lanes.md)). Run the
  specs you add or touch, not the whole suite; CI runs everything.

## Docker services start on their own

Locally, a run starts Docker Desktop, `postgres` and `redis` if they were stopped, and they stop again
after 10 idle minutes; several agents can test at once safely. `TIPME_SERVICES_AUTO=0` turns it off. See
[test services](../../docs/runbooks/test-services.md).

## What CI does with a changed spec

On a pull request with the label `burn-in`, the `e2e-burn-in` job runs every spec file the PR adds or changes five times, with no
retries (`--repeat-each=5 --retries=0`). A file whose edit is only comments or whitespace is left out (the
plan's summary names it); a comment after code on the same line still counts as a change. A `release/*`
branch into `dev` is not burnt in at all, like a release PR into `main`: the PRs it gathers were burnt in on
their own (`docs/runbooks/ci-shard-timings.md`). One failure in those runs fails the PR. The runs are spread over a
few jobs by recorded time (`scripts/ci-burn-in.mjs`): a heavy file's tests can land in different jobs, but
each test's five repeats always run together in one job, on one database. A file's `@alone` tests run in
their own `alone-N` jobs, one at a time as in the ordinary run; a serial file stays whole. Do the same
locally before pushing:

```sh
E2E_LANE=4 pnpm exec playwright test tests/e2e/my.spec.ts --repeat-each=5 --retries=0 --workers=2
```

## Checking on Linux before pushing

`scripts/e2e-linux.sh` runs spec files with Linux Chromium from the official Playwright Docker image (the
repo's Playwright version), to catch Linux-only differences (scrollbar gutters, fonts) on a Mac.

```sh
rm -rf apps/web/.next && E2E_LANE=4 TURBO_FORCE=true node scripts/build-e2e.mjs
E2E_LANE=4 node scripts/prepare-e2e-database.mjs
E2E_LANE=4 scripts/e2e-linux.sh tests/e2e/dialogs.spec.ts --workers=2
```

Only the browser runs in Docker. The test runner, web, API and worker run on the Mac as usual; the browser
reaches them through Playwright's own connection (`PW_TEST_CONNECT_EXPOSE_NETWORK=<loopback>`), so
`127.0.0.1` inside the browser is the Mac. That avoids `--network host` (not on Docker for Mac) and
`host.docker.internal` rewrites. It needs Docker running; the first run pulls a large image.

## WebKit (Safari's engine), nightly

Pull requests run Chromium only. `.github/workflows/webkit-nightly.yml` runs the whole suite in WebKit on
dev every night (and by hand from the Actions tab): `E2E_BROWSER=webkit` swaps each project for a WebKit
twin of the same name, `desktop` as Desktop Safari and `mobile` as an iPhone 15 (393 wide, touch, iOS user
agent), so `project.name === 'mobile'` checks keep working. Run it locally the same way:

```sh
E2E_LANE=4 E2E_BROWSER=webkit pnpm exec playwright test tests/e2e/my.spec.ts --workers=2
```

CI's WebKit is Linux's, and it does not keep Safari's focus rules; a Mac's WebKit does. On a Mac, Tab
reaches only form fields (links and buttons need Option+Tab) and a clicked button takes no focus, as in
Safari on a Mac and an iPhone. So specs that walk the page with Tab, or press a key after clicking,
fail on a Mac and pass in CI; and a Safari bug of that kind (a key handler that needs the clicked button
to have focus) shows only on a Mac. Check those with both. Elsewhere WebKit differs from Chromium in
ways a test must allow for: a computed `font-family` may come back unquoted (match `/^"?Name"?,/`),
clipboard permissions don't exist (use `allowClipboard` and `readClipboard` from `helpers.ts`), a
Blob request body reads as null, native radio groups stop at the ends where Chromium's wrap, a reload
takes images from the memory cache (so a `page.route` set before it never sees them: use a fresh
context), the window keeps no scroll anchoring when it narrows, `load` can come before hydration (wait
for the page's own ready signal before posting to it), and its devices are 2x (desktop) and 3x (phone),
so a screenshot read pixel by pixel takes `scale: 'css'`.

A test that cannot run in WebKit says why, next to the reason, never silently:
`test.skip(browserName === 'webkit', 'why')`. Only test-side reasons qualify (DevTools protocol calls,
Chromium's screenshot baselines); a real Safari bug is reported and fixed, not skipped.
