# Partner event gaps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settle a person's payout bank account as soon as the partner reviews it, and tell them once if it's rejected. Open a staff issue on `app.deauthorized`.

**Architecture:** The payments package parses two new event kinds. The database settle path tells the person in the same transaction as the move to `rejected`, using an in-app notice plus outbox mail. The API webhook service routes the kinds to the existing read-back or to `openIssue`.

**Tech Stack:** TypeScript, NestJS, Drizzle/Postgres, node:test.

**Spec:** `docs/superpowers/specs/2026-12-11-partner-event-gaps-design.md`

## Global Constraints

- Never call api.bachs.io or sandbox-api.bachs.io. Tests use fakes only (`fetchImpl` or fake providers).
- Users never see the partner's name. Use "our payment partner". Curly apostrophes.
- No partner `status_reason` text in notices, mail, logs or issues.
- Logs and issue summaries carry ids and the reason enum only, never bank numbers, names or emails.
- The event is a trigger only. The status comes from `payoutDestinationStatus` (the read-back).
- One notice and one email per rejected destination row, whatever path settles it and however many times.
- Integration tests run on lane 4 (`TIPME_TEST_LANE=4` or the repo's lane convention), never lane 9. Never `--no-verify`.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- A repeated `payout_destination.rejected` event (the partner retries up to 5 times) must not send a second notice or mail.
- The sweep settling a rejection, when the event was lost, must still tell the person.
- An event for a replaced or older destination must change nothing.
- `app.deauthorized` with platform scope (no `account`, our organization id) must reach the handler, not be ignored.
- An `app.deauthorized` with unexpected `reason` or id shapes must not 400 the webhook. Bad values become `other` or null.

---

### Task 1: Parse the two events (`packages/payments`)

**Files:**

- Modify: `packages/payments/src/provider.ts` (union, about L27-150)
- Modify: `packages/payments/src/bachs/webhooks.ts` (`SUPPORTED_EVENT_TYPES` L16, platform branch L221-231, new branches beside the `account` kind L260)
- Test: `packages/payments/test/bachs.test.mjs` (beside "account and capability webhooks retain only normalized lifecycle evidence", L651)

**Interfaces (Produces):**

```ts
| { kind: 'payout_destination'; eventId: string;
    eventType: 'payout_destination.approved' | 'payout_destination.rejected';
    accountReference: string; destinationReference: string }
| { kind: 'app_deauthorized'; eventId: string;
    authorizationReference: string | null; accountReference: string | null;
    reason: 'merchant' | 'app' | 'expired' | 'deleted' | 'suspended' | 'other' }
```

- [ ] **Step 1: Write the failing tests** using `signedEvent(provider, body)`:
  - A connected-account `payout_destination.rejected` with body `{ id:'evt_pd_1', type:'payout_destination.rejected', organization_id:'acct_ada123', account:'acct_ada123', data:{ destination_id:'pd_9xY', type:'bank_account', currency:'NGN', status:'rejected', status_reason:'Name mismatch at bank', is_usable:false, is_default:true, reviewed_at:'2026-12-11T09:00:00Z' } }` gives exactly `{ ok:true, event:{ kind:'payout_destination', eventId:'evt_pd_1', eventType:'payout_destination.rejected', accountReference:'acct_ada123', destinationReference:'pd_9xY' } }`. `JSON.stringify(result)` does not include `Name mismatch`.
  - `.approved` gives the same kind with eventType `payout_destination.approved`.
  - A missing or invalid `destination_id` (for example `'pd 1'`), or no account reference, gives `{ ok:false, reason:'malformed' }`. This matches how other events with a missing required field are treated.
  - `app.deauthorized` with platform scope (`organization_id: PLATFORM_ORG`, no `account`) and `data:{ object:'app_authorization', id:'cag_7Hq', account_id:'acct_biz42', app_id:'app_1', reason:'merchant' }` gives `{ kind:'app_deauthorized', eventId, authorizationReference:'cag_7Hq', accountReference:'acct_biz42', reason:'merchant' }`.
  - `reason:'weird'` gives `reason:'other'`. `id:'bad id!'` gives `authorizationReference:null`. Neither is malformed.
- [ ] **Step 2: Run** `cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/event-gaps && pnpm turbo run build --filter=@tipme/payments && cd packages/payments && node --test test/bachs.test.mjs`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Add both types to `SUPPORTED_EVENT_TYPES`. Exempt `app.deauthorized` from the platform-scope ignore. Build the kinds with `nullableString` and `partnerId()`.
- [ ] **Step 4: Run** the same command. Expected: all pass. Then run `pnpm turbo run typecheck --filter=@tipme/api`. Expected: errors only where the API switches over kinds; a non-exhaustive switch is fine for now. Task 3 wires those.
- [ ] **Step 5: Commit** with `feat(payments): parse payout destination review and app disconnect events`.

### Task 2: Tell the person on rejection, and the issue kind (`packages/database`, `contracts`, `mail`, web labels)

**Files:**

- Modify: `packages/database/src/schema.ts` (notifications kind CHECK, L1018-1025; issues kind via `ISSUE_KINDS`)
- Create: the migration via `cd packages/database && pnpm drizzle-kit generate` (expected `0153_*.sql`)
- Modify: `packages/database/src/operations/payout-destinations.ts` (`settlePendingPayoutDestination` L555, `refreshPendingDestination` L787)
- Modify: `packages/database/src/operations/account-mail.ts` (`mailForDomainEvent`, about L251)
- Modify: `packages/contracts/src/copy.ts` (add `PAYOUT_BANK_REJECTED_NOTICE`), `packages/contracts/src/ops.ts` (`ISSUE_KINDS`)
- Modify: `packages/database/src/operations/issues.ts` (`SEVERITY` L77, `summaryOf` L146)
- Create: `packages/mail/src/templates/types/payout-bank-rejected.ts`; register it in `packages/mail/src/templates/registry.ts`
- Modify: `apps/web/src/lib/notification-link.ts`, `apps/web/src/lib/ops-client.ts` (`ISSUE_KIND_LABELS`)
- Tests: `tests/integration/payout-destination-api.test.mjs` (beside L752-797), `packages/mail/test/templates.test.mjs` (samples), `apps/web/test/notification-link.test.mjs`

**Interfaces:**

- Consumes: none from Task 1.
- Produces:
  - `settlePendingPayoutDestination(db, { id, status }): Promise<boolean>` keeps its signature. When it moves a profile row to `rejected`, it writes the notice and the outbox event in the same transaction.
  - Notification kind `'payout_bank_rejected'`.
  - Outbox event name `'payout_destination.rejected'` with payload `{ profileId, destinationId }`.
  - Mail type `'payout_bank_rejected'` with data `{ firstName }`.
  - Issue kind `'partner_app_deauthorized'` with severity `'account'`.
  - `PAYOUT_BANK_REJECTED_NOTICE = { title: 'Your bank account wasn’t accepted', body: 'Our payment partner can’t pay to this account. Please add another.' }`.

- [ ] **Step 1: Write the failing tests:**
  - **Integration (lane 4).** A profile with a `pending_review` destination, with `fakeBachs({ payoutDestinationStatus: async () => 'rejected' })`. After `sweepPayoutSetup(database.db, { provider })`:
    - exactly one `notifications` row of kind `payout_bank_rejected` for that user, with the copy above;
    - one outbox row `payout_destination.rejected`;
    - after the mail outbox is processed (use the suite's existing outbox or mail helper), one queued mail of type `payout_bank_rejected` to the verified email.
      Running the sweep again, then `refreshPendingDestination` again, adds no rows.
  - A `usable` result writes no notice.
  - A business destination is untouched, as today.
  - **Mail template sample test:** the rendered text contains "Add another account" and a link to `/dashboard/settings#get-paid`, and contains no `Bachs`.
  - **notification-link:** `payout_bank_rejected` maps to `{ href: '/dashboard/settings#get-paid', label: 'Go to Get paid' }`.
- [ ] **Step 2: Run** the build for database, mail, contracts and web, then the three tests. Expected: fail.
- [ ] **Step 3: Implement.**
  - Do the transition in a transaction. Use `UPDATE … RETURNING profile_id` so you know the row moved. Insert the notice with `id: idFromKey('payout_bank_rejected.' + id)` and `onConflictDoNothing`, then call `enqueueOutbox` (pattern: `dispute-hold.ts:38-70`).
  - In `mailForDomainEvent`, map the event to `mailOwner({ profileId, type:'payout_bank_rejected', data:{ firstName }, dedupeKey:'payout_bank_rejected.' + destinationId })`.
  - Add the issue kind in all five places, with web label `'Partner app disconnected'`.
  - Generate the migration.
- [ ] **Step 4: Run** the tests again, plus `pnpm turbo run lint typecheck --filter=@tipme/database --filter=@tipme/mail --filter=@tipme/contracts --filter=@tipme/web`. Expected: pass.
- [ ] **Step 5: Commit** with `feat: tell the person once when their payout bank account is rejected`.

### Task 3: Route the events in the webhook service (`apps/api`)

**Files:**

- Modify: `apps/api/src/webhooks/webhook.service.ts` (`applyBachs`, L459-461, plus two private handlers)
- Test: `tests/integration/bachs-account-webhooks.test.mjs`

**Interfaces:**

- Consumes: the Task 1 kinds, the Task 2 issue kind, `refreshPendingDestination(db, provider, { profileId, accountReference, log, onReadFailure })`, `getPayoutDestination`, and `openIssue(db, { dedupeKey, kind, subject, now })`.
- Produces: the `applyBachs` outcomes `'destination_refreshed'` and `'issue_opened'`.

- [ ] **Step 1: Write the failing tests** (lane 4) using `activeAccount(t)`, plus a pending destination `pd_9xY` for the profile:
  - The event `{ kind:'payout_destination', eventType:'payout_destination.rejected', accountReference:'acct_ada123', destinationReference:'pd_9xY' }`, with a fake reader whose `payoutDestinationStatus` returns `'rejected'`, gives `'destination_refreshed'`. The row is `rejected` and one `payout_bank_rejected` notice exists. Repeating the same event gives `'destination_refreshed'` and still one notice.
  - An event for `pd_OTHER` gives `'ignored'` and makes no read-back call.
  - A business account gives `'ignored'`.
  - An unknown account ref gives `'unmatched'` with an `unknown_account` row, as today.
  - A read-back that throws gives `'destination_refreshed'`, the row stays `pending_review`, and nothing is thrown.
  - `{ kind:'app_deauthorized', eventId:'evt_ad_1', authorizationReference:'cag_7Hq', accountReference:'acct_ada123', reason:'merchant' }` gives `'issue_opened'`: one issue of kind `partner_app_deauthorized`, subject profile = Ada, dedupe key `partner_app_deauthorized.cag_7Hq`. Repeating it gives `'issue_opened'` and still one issue. With `authorizationReference:null` the dedupe key uses the eventId.
  - **Signed end-to-end** through `BachsWebhookController` with a platform-scope `app.deauthorized` returns `{ data:{ outcome:'issue_opened' } }`, and the logs contain no `acct_` value.
- [ ] **Step 2: Run** `pnpm turbo run build --filter=@tipme/api...` and the test file on lane 4. Expected: fail.
- [ ] **Step 3: Implement** the two handlers as in the spec's "Handling" section. Publish `payments.changed` to the profile after a refresh. Log with `this.logger.warn` and ids and reason only.
- [ ] **Step 4: Run** the test file and `bachs-payout-webhooks.test.mjs` (to check nothing regressed), plus `pnpm turbo run lint typecheck --filter=@tipme/api`. Expected: pass.
- [ ] **Step 5: Commit** with `feat(api): settle payout destination reviews on the event, and flag app disconnects`.
