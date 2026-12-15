# Live payments hold — plan

**Spec:** `docs/superpowers/specs/2026-12-14-live-payments-hold-design.md` (owner's answers, 14 Dec 2026). A product
control, not a regulatory approval.

**Goal:** a money switch `live_payments` that can only close new money in. On, everything is as today
(`PAYMENTS_LIVE_ENABLED` and `LIVE_CHECKOUT_HANDLES` still decide). Off, tip, Pro and Giving checkouts refuse;
auto-renew charges due wait and are caught up once it is back on.

## Constraints

- Never call the partner's real or sandbox API; tests use the pretend provider only.
- Users never see the partner's name.
- Webhooks, confirmations, refunds, withdrawals and ledger entries are never read against the switch.
- No migration: `seedFeatureSwitches` writes a row for every key without one at each start.
- e2e on lane 2 only; one heavy job at a time.

## Tasks

1. **Contracts** (`packages/contracts/src/switches.ts`): the `live_payments` entry (money, `default: false` for the
   read-failure fallback, a new `seed: true` for the first-start row and a missing row, `env: null` since it
   replaces no variable, a new `closesAlone: true`). `OpsFeatureSwitch.envName` becomes nullable and gains
   `closesAlone`. `OpsLiveNow.checkout` gains `held`. Tests: `packages/contracts/test/switches.test.mjs`.
2. **Database** (`feature-switches.ts`): seed and missing-row fallback use `seed ?? default`; a failed read with
   nothing cached still takes `default` (closed). `setFeatureSwitch` takes an optional audit note. New
   `livePaymentsHolds(db, {since, now})`: past hold intervals from the switch history. Tests: unit
   `feature-switch-cache.test.mjs`, integration `feature-switches.test.mjs`.
3. **Approval rule** (`apps/api/src/ops/switches.controller.ts`): for a `closesAlone` switch, a change to off runs
   at once (still `switches.manage`, fresh code, Why), audited with `approvedBy` null and a note; on keeps
   `feature_switch.set`. Test: `tests/integration/feature-switches-api.test.mjs`.
4. **Checkout gates**: tip quote and intent (`refuseWhileClosed`, `TIPPING_NOT_OPEN`), Pro purchase
   (`PRO_BILLING_OFF`, and `billingOn` false), Giving Pro purchase (`PRO_BILLING_OFF`), Giving gift start
   (`GIVING_NOT_TAKING_GIFTS`). Tests: integration checkout, Pro, Giving Pro and gift files; an API unit test that
   a failed read with nothing cached closes checkout.
5. **Auto-renew** (`renewProAutomatically`, worker `pro.renew`): while held, no new renewal charge (lost answers
   are still asked again with the same key: a payment already started). Once on, months whose last day fell in a
   hold are renewed if nothing else has renewed or replaced them. Test: `pro-auto-renew.test.mjs`.
6. **Admin**: Switches page hint for a `closesAlone` switch, no "Replaces" line without a variable; Overview line
   "Live payments: held. Checkout closed for everyone." Tests: web unit tests.
7. **e2e** (`tests/e2e/live-payments-hold.spec.ts`): hold off → tip page closed → on with a second person → open.
8. Runbook row in `docs/runbooks/settings-and-switches.md`; `pnpm api:openapi --check`.
