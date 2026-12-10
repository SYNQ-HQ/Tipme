# Visual quality gate

> **10 Dec 2026: screenshot specs removed.** While the UI is being redone, the owner removed the
> Playwright screenshot comparisons (`design-system`, `profile` and `studio-styles` visual specs and
> their baselines). Axe, keyboard, reflow, reduced-motion and forced-colors coverage and the
> functional tests stay. The rest of this document applies if screenshot specs come back.
>
> **10 Dec 2026, later: axe and exact-look checks off too.** The owner: "We should ignore for now
> even. We have no idea how the final ui would be yet." One switch, `TIPME_UI_CHECKS`
> (`tests/e2e/ui-checks.ts`, default `ignore`), turns off in the e2e suite: every axe run
> (`expectAccessible` and the direct `AxeBuilder` runs), the contrast probes computed from colours,
> and the exact-look assertions (a colour, shadow, font, border, opacity, the press transform),
> which go through `look()` or skip a look-only test with `lookOnly()` (`tests/e2e/helpers.ts`).
> Skipped checks leave a `ui-checks` note on the test. Keyboard, focus visibility, reflow and
> overflow, 44 px targets, reduced motion, forced colours and every functional test stay enforced.
> The release check's accessibility follows its own `--a11y` flag (report-only on both deploys,
> `docs/runbooks/production.md` §7). **To turn them back on:** uncomment `TIPME_UI_CHECKS: enforce`
> in the e2e job of `.github/workflows/ci.yml` (and add it to the burn-in job, `webkit-nightly.yml`
> and `studio-nightly.yml`), or run `TIPME_UI_CHECKS=enforce pnpm test:e2e` locally.

High-fidelity completion requires both automated and human evidence.

## Automated

- Deterministic Playwright screenshots at approved desktop and mobile viewports.
- Axe, keyboard, 320px reflow, reduced-motion, and forced-colors coverage.
- Functional quote, checkout, pending, and verified-success tests remain green.
- Fonts are ready, animations/caret are controlled, and fixture data is stable before capture.

## Human review

- Compare composition, typography, crop, material edges, press states, shadow restraint, and purple concentration with the repository-owned board.
- Review screenshot diffs; never update baselines solely to make CI green.
- Check touch, keyboard, 200% zoom, images/fonts disabled, slow network, and screen-reader smoke.

Baseline changes require an explanation of the intended visual decision. Final parity remains blocked while `reference/tipme-interface-directions.png` is absent.

## Baseline authority

Only an intentional design change may update a screenshot baseline. The author must run the visual spec without update mode first, inspect the produced actual/diff images at desktop and mobile, explain the intended change in the commit, then run with `--update-snapshots`. A reviewer must compare the resulting baseline with this document's anatomy checklist. CI failure alone is never permission to accept a new baseline.
