# Giving: get ready to take gifts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give a new organisation's owner one clear path from "registered" to "verified". This needs a Get ready checklist, a Send for verification form, one-line waits that link to it, in-app outcome notices and a categories list that can be read.

**Architecture:** The verification API is already built (`apps/api/src/giving/giving-verification.controller.ts`). This plan adds:

- **Database:** a migration for two notice kinds and a `giving_organisation_id` column on `notifications`, written by `giving-ops.ts`.
- **Web lib:** pure modules that decide the checklist, the waits and the send rule, each unit-tested in node.
- **Web screens:** client sections on the Giving tab that use those modules, plus a small `RowMenu` for category actions.
- **E2E:** `tests/e2e/giving-setup.spec.ts` moves from "no upload" (G-R38) to the new behaviour.

**Tech Stack:** TypeScript strict. Drizzle on Postgres (`packages/database`), Zod contracts and copy (`packages/contracts`), NestJS (`apps/api`), Next.js App Router client islands (`apps/web`). Tests use `node --test` and Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-giving-get-ready-design.md` (owner approved 10 Dec 2026). It builds on `docs/superpowers/specs/2026-11-23-tipme-giving-design.md` §6.2 and §6.6. Executors read both.

## Global Constraints

- **Words.** User-facing copy never says "approved", "licensed" or "regulated" (say "verified"). It never names the payment partner ("our payment partner" if needed). Every word lives in `GIVING_COPY` (`packages/contracts/src/copy.ts`). `packages/contracts/test/giving-copy.test.mjs` bans `/bachs|wallet|licen[cs]ed|regulated|approved|insured|protected/i` over all of it.
- **No regulatory claims.** Nothing here is a regulatory approval (`docs/00-DECISIONS.md`). Don't promise how long TipMe takes to check.
- **Giving stays off in production.** No switch, env or flag changes. With `giving` off, every route answers 404 and the tab is the generic not-found, as today.
- **Suspended organisations are unchanged** (R6): no checklist, no form, the existing "Paused by TipMe" words.
- **Owner only.** The verification API answers only the owner (`manage_verification_plan`; an HQ admin gets the unknown-organisation 404). The web never calls it for another role.
- **UI checks.** During the redesign, accessibility (axe, `withAxe`/`expectAccessible`) and exact-look (`look()`) e2e checks are advisory (`tests/e2e/ui-checks.ts`, `tests/e2e/helpers.ts`). Behaviour checks stay enforced: visibility, copy, roles, labels, focus, overflow.
- **Integration tests use lanes 3–8.** Never lane 9, and avoid 6. Run one file at a time:
  `pnpm turbo run build --filter='!@tipme/web' && TIPME_TEST_DATABASE=tipme_test_lane$LANE node --test --test-concurrency=1 <file>`.
- **E2E runs only on GitHub CI, never locally.** Locally, lint and typecheck the spec. CI's `e2e-burn-in` runs a changed spec 5 times.
- **Mac load.** At most 2 heavy builds or suites at once.
- **Screenshots.** Every UI task's screens need phone (390) and desktop (1440) screenshots for the PR body. Use test data only, and put them on the `pr-assets` branch under `pr-<n>/`.
- **Design.** Read `docs/design/DESIGN-CONSTITUTION.md`, `REFERENCE-ANATOMY.md`, `RESPONSIVE-COMPOSITION.md` and `VISUAL-QUALITY-GATE.md` before UI work. Reuse `@tipme/ui` (`Button`, `InputField`, `TextareaField`, `Slip`, `StateLine`, `Lamp`, `Skeleton`) and the existing `business-*`/`giving-*` classes. Keep the app's current style ("crisp, not restyle"). No new packages.
- **Migration number** is the next free one at build time (`ls packages/database/drizzle/*.sql | tail -1`; 0148 is the latest now). Deployed migrations are never edited.
- **Commits** end with the builder's own `Co-Authored-By` trailer. Never `--no-verify`. Never bare `git stash`.

## Review Focus

1. **The owner types details, then presses Send to TipMe without Save.** Expected: the details are saved first and then sent, so nothing typed is lost and the API never refuses for missing details the owner could see on screen. Pinned in Task 7 (e2e).
2. **A refused upload: wrong type, over 5 MB, offline, or the 10-document cap (`GIVING_DOCUMENT_LIMIT`).** Expected: one clear line, the form still usable, and no document shown as sent. Pinned in Task 3 (`documentProblem`) and Task 7 (e2e wrong type).
3. **An HQ admin opens a pending organisation.** Expected: no checklist, no form, no call to the owner-only verification API (so no 404 error state), and the wait lines show without a link. Pinned in Task 3 (unit) and Task 7 (e2e).
4. **`more_needed` with every document still on file.** Expected: TipMe's note shows first and Send to TipMe is enabled at once. A new upload of a kind replaces what the form shows for that kind. Pinned in Task 3 (`canSend`, `latestDocument`) and Task 7 (e2e).
5. **A notification link with a hash (`#verification`) opened before the organisation loads.** Expected: the page scrolls to the section once it renders. A second round of "more needed" gives a second notice, and a retried write never gives a duplicate. Pinned in Task 1 (integration) and Task 5 (shell effect, e2e in Task 7).

---

### Task 1: In-app outcome notices (database, contracts)

**Files:**

- Create: `packages/database/drizzle/<NNNN>_giving_verification_notices.sql`, plus its `meta/_journal.json` entry and snapshot. Generate them as the repo does (`pnpm --filter @tipme/database generate`), then rename the file and its tag.
- Modify: `packages/database/src/schema.ts` `notifications` (~:979):
  - Add `givingOrganisationId: uuid('giving_organisation_id').references(() => givingOrganisations.id)`, nullable, as `businessId` is.
  - Add `'giving_verified', 'giving_more_needed'` to the `notifications_kind` check, with a one-line comment citing this spec.
- Modify: `packages/database/src/operations/giving-ops.ts`: `verifyGivingOrganisation` (~:408) and `requestMoreVerification` (~:489).
- Modify: `packages/database/src/operations/notifications.ts` `listNotifications`: map the new column.
- Modify: `packages/contracts/src/dashboard.ts` `NotificationView`: add `givingOrganisationId: string | null` with a doc comment.
- Modify: `packages/contracts/src/copy.ts`: add `GIVING_COPY.notices`.
- Test: `packages/database/test/integration/giving-verification.test.mjs` and `packages/contracts/test/giving-copy.test.mjs`.
- Regenerate: `docs/api/openapi.json` (`pnpm api:openapi`), because `NotificationView` is in it.

**Interfaces:**

- Produces:
  - Notification kinds `'giving_verified' | 'giving_more_needed'`.
  - `NotificationView.givingOrganisationId: string | null`.
  - `GIVING_COPY.notices`:
    - `verifiedTitle: (organisation: string) => string` gives `${organisation} is verified`.
    - `verifiedBody: string` is `Your giving page takes gifts now. Your link and QR codes are ready.`
    - `moreTitle: (organisation: string) => string` gives `TipMe needs more for ${organisation}`.
    - `moreBody: (note: string) => string` gives `TipMe’s note: ${note}`.
    - `verifiedLink: 'Open Giving'` and `moreLink: 'See what’s needed'`.

- [ ] **Step 1: Write the failing tests.** Add subtests inside `giving verification and staff review`, using that file's `submitted()`, `ask()`, `approve()`, `staff()` and `ADA` helpers:
  - `verifying tells the owner in the app once, naming the organisation`:
    - After `approve`, `SELECT kind, giving_organisation_id, title, body FROM notifications WHERE user_id = $1 AND kind = 'giving_verified'` returns exactly 1 row.
    - That row has `giving_organisation_id === org.id`, `title === 'Grace Assembly is verified'` and `body === GIVING_COPY.notices.verifiedBody`.
    - `(await listNotifications(db, ADA.userId, {})).find(n => n.kind === 'giving_verified').givingOrganisationId === org.id`.
  - `asking for more tells the owner in the app with TipMe’s note, once per round`:
    - `requestMoreVerification` with note `'Please send a clearer certificate.'` gives 1 `giving_more_needed` row. Its `body` is `'TipMe’s note: Please send a clearer certificate.'` and its `giving_organisation_id` is `org.id`.
    - The owner sends again (`submitVerification`), then staff ask again with note `'One more page, please.'`. Now there are 2 rows, one body per note.
  - `only the owner gets the notice`: give the organisation an `hq_admin` seat. After verifying, that user has 0 `giving_%` notifications.
  - In `giving-copy.test.mjs`, under `the strings the spec fixes are exact`, add equality asserts for `GIVING_COPY.notices.verifiedTitle(ORG)` and `GIVING_COPY.notices.moreBody('x')`.
- [ ] **Step 2: Run** `pnpm turbo run build --filter='!@tipme/web' && TIPME_TEST_DATABASE=tipme_test_lane4 node --test --test-concurrency=1 packages/database/test/integration/giving-verification.test.mjs`. Expected: FAIL, because no `giving_verified` row exists. Then run `pnpm --filter @tipme/contracts build && pnpm --filter @tipme/contracts test`. Expected: FAIL, because `notices` is undefined.
- [ ] **Step 3: Implement.**
  - Do the schema and migration first, then the contracts.
  - In `giving-ops.ts` add a private `tellOwnerInApp(tx: Tx, input: { userId: string; kind: 'giving_verified' | 'giving_more_needed'; organisationId: string; title: string; body: string; key: string; now: Date }): Promise<void>`. It inserts with `id: idFromKey(input.key)` (from `./collect-guards.js`) and `.onConflictDoNothing()`, as `tellPersonOnce` in `bank-name-reviews.ts:358` does.
  - Call it right after each `mailOwner`, inside the same `if (owner)`. Use the mail's dedupe suffixes as keys: `giving_verified.${submission.id}` and `giving_more_needed.${submission.id}.${submission.submittedAt?.getTime() ?? 0}`.
  - `listNotifications` maps `givingOrganisationId: row.givingOrganisationId`.
- [ ] **Step 4: Run** the Step 2 commands. Then run `packages/database/test/integration/notifications.test.mjs` and `tests/integration/notifications-api.test.mjs` on the same lane, one at a time. Fix any exact-shape assert to include `givingOrganisationId: null`. Expected: `# fail 0`. Run `pnpm --filter @tipme/api build && pnpm api:openapi` and keep the regenerated `docs/api/openapi.json`.
- [ ] **Step 5: Commit** `feat(giving): tell the owner in the app when TipMe verifies or needs more`.

### Task 2: Notification links to the organisation's Giving tab

**Files:**

- Modify: `apps/web/src/lib/notification-link.ts` and `apps/web/src/components/dashboard/notification-bell.tsx` (~:302)
- Test: `apps/web/test/notification-link.test.mjs`

**Interfaces:**

- Consumes: `NotificationView.givingOrganisationId` and `GIVING_COPY.notices.verifiedLink` / `moreLink` (Task 1).
- Produces: `notificationLink(kind: string, givingOrganisationId: string | null = null): { href: string; label: string } | null`. Existing one-argument callers keep working.

- [ ] **Step 1: Write the failing tests** (`ORG = '0b0e6a52-…'`, any uuid):
  - `a verified organisation’s notice opens its Giving tab`: `notificationLink('giving_verified', ORG)` deep-equals `{ href: `/dashboard/giving?org=${ORG}`, label: GIVING_COPY.notices.verifiedLink }`.
  - `more needed opens the Verification section`: `notificationLink('giving_more_needed', ORG)` gives `href` `/dashboard/giving?org=${ORG}#verification` and `label` `GIVING_COPY.notices.moreLink`.
  - `a Giving notice with no organisation has no link`: both kinds with `null` give `null`.
  - Extend `the bell takes its links from notificationLink…`: the bell source contains `notificationLink(n.kind, n.givingOrganisationId)`.
- [ ] **Step 2: Run** `pnpm --filter @tipme/contracts build && (cd apps/web && node --test test/notification-link.test.mjs)`. Expected: FAIL on the new tests.
- [ ] **Step 3: Implement** the two `case`s. Wrap the id in `encodeURIComponent`. Pass the id from the bell.
- [ ] **Step 4: Run** Step 2 again, then `pnpm --filter @tipme/web typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(giving): verification notices open the organisation’s Giving tab`.

### Task 3: Get-ready rules and words (pure)

**Files:**

- Create: `apps/web/src/lib/giving/get-ready.ts`. It imports only types from `@tipme/contracts` and values from `@tipme/contracts` / `@tipme/contracts/copy`, never `@/…`, so node can test it.
- Modify: `packages/contracts/src/copy.ts`:
  - Add `GIVING_COPY.setup.getReady`.
  - Extend `GIVING_COPY.setup.verification`, `setup.categories` and `setup.look`.
  - Replace the G-R38 comment above `setup:` (~:347) with one citing this spec.
- Test: `apps/web/test/giving-get-ready.test.mjs` and `packages/contracts/test/giving-copy.test.mjs`.

**Interfaces:**

- Produces (used by Tasks 4–6):
  - `type GetReadyStepId = 'created' | 'categories' | 'send' | 'checking' | 'verified'`
  - `type GetReadyStepState = 'done' | 'current' | 'waiting'`
  - `getReadySteps(o: Pick<GivingOrganisationDetail, 'role' | 'status' | 'verification'>): { id: GetReadyStepId; state: GetReadyStepState }[] | null`. It is null unless `role === 'owner' && status === 'pending'`.
  - `verificationWait(o: Pick<GivingOrganisationDetail, 'role' | 'status' | 'verification'>): { href: '#verification'; label: string } | null`:
    - null unless the role is owner and the status is pending;
    - the `checking` step's name while `submitted`;
    - otherwise the `send` step's name.
  - `canSend(view: Pick<GivingVerificationView, 'state' | 'missing'>, draft: { registeredName: string; contactPerson: string }): boolean`
  - `documentProblem(file: { type: string; size: number }): 'type' | 'size' | null`. It uses `GIVING_DOCUMENT_TYPES` and `GIVING_DOCUMENT_MAX_BYTES`.
  - `latestDocument(view: Pick<GivingVerificationView, 'documents'>, kind: GivingDocumentKind): GivingVerificationDocument | null`
- Copy keys. The exact strings marked † are fixed by the spec. Write the rest in the same plain voice.
  - `getReady.title` † `Get ready to take gifts`, and `getReady.lead(organisation)`.
  - `getReady.steps`:
    - `created` † `Organisation created`
    - `categories` † `Your categories are ready`
    - `send` † `Send for verification`
    - `checking` † `TipMe is checking`
    - `verified` † `Verified`
  - `getReady.categoriesLink`, `getReady.sendHint`, `getReady.moreHint`, `getReady.checkingHint` and `getReady.verifiedHint`.
  - Screen-reader suffixes `getReady.done` / `next` / `notYet`.
  - `verification` additions:
    - Field labels: `registeredName` `Registered name`, `registrationNumber` `Registration number (CAC)`, `contactPerson` `Contact person`, `authorityNote` `Note on authority (optional)`, each with a hint.
    - `documentKinds`: `registration_certificate` `Registration certificate (CAC)`, `proof_of_authority` `Proof of authority to receive funds`, `other` `Other document`.
    - `documentsHint` `PDF, PNG or JPEG, 5 MB each.`, `wrongType` `Choose a PDF, PNG or JPEG file.` and `tooBig` `Each file can be 5 MB at most.`
    - `uploaded(kindWords, size, date)`, `uploading`, `save` `Save details`, `send` † `Send to TipMe`, `sending` and `stillNeeded(list)`.
    - `submittedTitle` † `TipMe is checking`, `submittedBody(organisation, date)`, `moreTitle` `TipMe needs a little more`, `moreLead`, `verifiedNext`, `codesLink` and `ownerSends`. `ownerSends` is the line an HQ admin sees: `Your organisation’s owner sends it for verification.`
    - No promise of when TipMe checks.
  - `categories.more` † `More` and `categories.moreLabel(name)` `More for ${name}`.
  - `look.waits(organisation)`, the preview's wait line.

- [ ] **Step 1: Write the failing tests** in `giving-get-ready.test.mjs`:
  - `an owner who has sent nothing: created and categories done, send is next`: for each of `not_started`, `draft` and `more_needed`, `getReadySteps({ role: 'owner', status: 'pending', verification })` maps to states `['done','done','current','waiting','waiting']` with ids in that order.
  - `sent: TipMe is checking is next`: `submitted` gives `['done','done','done','current','waiting']`.
  - `no checklist once verified, while suspended, or for anyone but the owner`: `status: 'verified'`, `status: 'suspended'` and `role: 'hq_admin'` (pending) each give `null`.
  - `the wait line links to the step that is next`:
    - owner, `not_started`, gives `{ href: '#verification', label: 'Send for verification' }`;
    - owner, `submitted`, gives the label `'TipMe is checking'`;
    - `verified`, `suspended` and `hq_admin` give `null`.
  - `Send to TipMe needs every document and both names`:
    - `{ state: 'draft', missing: [] }` with both names gives `true`;
    - `missing: ['proof_of_authority']` gives `false`;
    - `registeredName: '   '` gives `false`;
    - `state: 'submitted'` and `'approved'` give `false`;
    - `{ state: 'more_needed', missing: [] }` gives `true`.
  - `a document must be a PDF, PNG or JPEG of 5 MB at most`:
    - `text/plain` gives `'type'`;
    - `application/pdf` at `5 * 1024 * 1024` gives `null`, and one byte more gives `'size'`;
    - `image/jpeg` at 10 bytes gives `null`.
  - `the latest upload of a kind is the one shown`: two `registration_certificate` documents with `uploadedAt` 10:00 and 11:00 give the 11:00 one, and `other` gives `null`.
  - In `giving-copy.test.mjs`: assert each † string exactly. The banned-words test already covers the new keys.
- [ ] **Step 2: Run** `pnpm --filter @tipme/contracts build && pnpm --filter @tipme/contracts test && (cd apps/web && node --test test/giving-get-ready.test.mjs)`. Expected: FAIL (module not found, keys missing).
- [ ] **Step 3: Implement** `get-ready.ts` and the copy.
- [ ] **Step 4: Run** Step 2 again. Expected: PASS, and the banned-words test PASS.
- [ ] **Step 5: Commit** `feat(giving): the get-ready checklist’s rules and words`.

### Task 4: Send for verification (the Verification section)

**Files:**

- Modify: `apps/web/src/lib/giving/setup-api.ts`. Add the four calls below.
- Modify: `apps/web/src/app/dashboard/giving/sections/verification.tsx`. This is a rewrite: drop the G-R38 comment.
- Create: `apps/web/src/app/dashboard/giving/sections/verification-form.tsx`. Split it out so `verification.tsx` stays a state switch.
- Modify: `apps/web/src/app/dashboard/giving/register/register-form.tsx`: replace the G-R38 sentence in the doc comment (~:24) with "the Giving tab's checklist takes the owner to verification".
- Modify: `apps/web/src/app/dashboard/dashboard.css`. Add a `giving-verification*` block next to the other `giving-*` rules.

**Interfaces:**

- Consumes: `canSend`, `documentProblem` and `latestDocument` (Task 3); the `SectionProps` `onChange` from `giving-shell.tsx`.
- Produces:
  - `loadGivingVerification(id: string)` gives `apiFetch<GivingVerificationView>` from GET `${base(id)}/verification`.
  - `saveGivingVerification(id: string, body: GivingVerificationInput)` sends a PUT to the same path.
  - `uploadGivingDocument(id: string, kind: GivingDocumentKind, file: Blob)` gives `apiFetch<{ documentId: string }>` from POST `${base(id)}/verification/documents?kind=${kind}` with `{ file }`.
  - `submitGivingVerification(id: string)` sends a POST to `${base(id)}/verification/submit`.
  - After a submit, `onChange({ ...organisation, verification: view.state })`, so the checklist (Task 5) moves at once.

What the section shows, by case:

| Case                           | Shows                                                                                                                                                                |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `suspended`                    | Unchanged: today's `Slip`.                                                                                                                                           |
| `verified`                     | `verifiedTitle`/`verifiedBody`, then `verifiedNext`, with the page link (`organisation.links.page`) and `#codes` (`codesLink`).                                      |
| pending, not owner             | Today's `pendingTitle`/`pendingBody` plus `ownerSends`. **No verification fetch.**                                                                                   |
| owner, loading or failed       | `Skeleton`, or `LoadFailed` with retry.                                                                                                                              |
| owner, `submitted`             | Read only: `submittedTitle`, `submittedBody(name, dateOf(submittedAt))`, the saved details as a `<dl>`, and one line per document kind (`uploaded(...)`). No inputs. |
| owner, `more_needed`           | A `Slip` (`moreTitle`, `moreLead` + `staffNote`) **above** the form, then the form.                                                                                  |
| owner, `not_started` / `draft` | The form.                                                                                                                                                            |

**The form:**

- Fields: `InputField` × 3 (`maxLength` 120, 40, 80) and `TextareaField` (500), filled from the view.
- One file input per kind in `view.requiredDocuments`, labelled with `documentKinds[kind]`, with `accept="application/pdf,image/png,image/jpeg"`, as in the dispute-evidence upload (`apps/web/src/app/ops/collect/disputes/[id]/page.tsx:180-270`). Check `documentProblem` before sending. Reset `input.value` after each choice. After a successful upload, read the view again. Show `latestDocument` per kind.
- Buttons: `save` (PUT) and `send`.
- `send` is disabled unless `canSend(view, draft)`. While disabled, a hint lists `stillNeeded(...)` from `missing` plus any blank required name.
- `send` first PUTs the current draft. It submits only if the PUT succeeded.
- Refusals go through `refusalOf(result, FIELDS)`. A field error sits on its field, and anything else goes in a `StateLine tone="error"`. The busy state disables both buttons and the file inputs.

- [ ] **Step 1: Write the failing test.** Add `apps/web/test/giving-verification-api.test.mjs`, a source-level check like the bell test.
  - `setup-api.ts` exports the four functions.
  - `verification.tsx` no longer contains `G-R38`.
  - `verification.tsx` calls `loadGivingVerification` only behind a `role === 'owner'` check (match `/role === 'owner'[\s\S]*loadGivingVerification|loadGivingVerification[\s\S]*role === 'owner'/`).

  The behaviour itself is pinned in Task 7's e2e.

- [ ] **Step 2: Run** `(cd apps/web && node --test test/giving-verification-api.test.mjs)`. Expected: FAIL.
- [ ] **Step 3: Implement** the calls, the section, the form and the CSS, following the table. Use `data-testid="giving-verification"` on the state line as today, because e2e reads it.
- [ ] **Step 4: Run** Step 2, then `pnpm --filter @tipme/web lint && pnpm --filter @tipme/web typecheck && pnpm --filter @tipme/web test`. Expected: PASS.
- [ ] **Step 5: Screenshots** (taken by the controller, not by a local e2e run), 390 and 1440:
  - the form, empty;
  - the form with a wrong-type file refused;
  - `submitted`;
  - `more_needed` with a note;
  - verified, with next steps.
- [ ] **Step 6: Commit** `feat(giving): the owner sends the organisation for verification`.

### Task 5: The checklist and the wait lines (R1, R3)

**Files:**

- Create: `apps/web/src/app/dashboard/giving/get-ready.tsx`, which exports `GetReadyChecklist`.
- Create: `apps/web/src/app/dashboard/giving/waits-on-verification.tsx`, which exports `WaitsLine`.
- Modify: `apps/web/src/app/dashboard/giving/giving-shell.tsx`, `sections/codes.tsx` (~:109), `sections/plan.tsx` (~:134, the `not_verified` line), `sections/look.tsx` (under the preview when not verified) and `apps/web/src/app/dashboard/dashboard.css`.

**Interfaces:**

- Consumes: `getReadySteps`, `verificationWait` and `GIVING_COPY.setup.getReady` (Task 3); the `#verification` section (Task 4).
- Produces:
  - `GetReadyChecklist({ organisation }: { organisation: GivingOrganisationDetail }): JSX.Element | null`.
  - `WaitsLine({ organisation, children }: { organisation: GivingOrganisationDetail; children: ReactNode }): JSX.Element`. It renders `<p className="tm-hint" data-testid="giving-waits">{children} <a href={wait.href}>{wait.label}</a></p>`, with no link when `verificationWait` is null.

**What it does:**

- **Checklist:**
  - `<section id="get-ready" aria-labelledby="get-ready-title" className="business-section giving-section giving-ready">` holds an `h2` (`getReady.title`), the lead and an `<ol aria-label={getReady.title}>`.
  - Each `<li>` holds a `Lamp` (done `purple`, otherwise `off`), the step name and an sr-only suffix (`done` / `next` / `notYet`). The current `<li>` has `aria-current="step"`.
  - `categories` carries a link to `#categories`. `send` (current) carries `<a href="#verification">` with the step name, and `moreHint` when `verification === 'more_needed'`. `checking` (current) carries `checkingHint`.
- **Shell:** render `<GetReadyChecklist>` above `<GivingOverviewSection>`. Add a `useEffect` keyed on `detail?.id`. Once a detail renders, if `location.hash` names an element on the page, `scrollIntoView({ block: 'start' })`. There's no smooth scroll, so reduced motion holds. This makes a notice's `#verification` work after the async load.
- **Waits:** wrap the existing `codes.notVerified(name)` and `plan.notVerified` lines in `WaitsLine`, and add `look.waits(name)` under the Look preview when `status === 'pending'`. Suspended keeps today's words with no link.

- [ ] **Step 1: Write the failing test.** Extend `apps/web/test/giving-get-ready.test.mjs` with a source check, `every place that waits on verification uses WaitsLine`. It asserts that `sections/codes.tsx`, `sections/plan.tsx` and `sections/look.tsx` each contain `<WaitsLine`, and that `giving-shell.tsx` contains `<GetReadyChecklist`. Behaviour is pinned in Task 7.
- [ ] **Step 2: Run** `(cd apps/web && node --test test/giving-get-ready.test.mjs)`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** Step 2, then the web lint, typecheck and test set from Task 4 Step 4. Expected: PASS.
- [ ] **Step 5: Screenshots** (controller), 390 and 1440:
  - the checklist at `not_started`;
  - the checklist at `submitted`;
  - the Codes and Plan wait lines.
- [ ] **Step 6: Commit** `feat(giving): a get-ready checklist on the Giving tab, and every wait links to it`.

### Task 6: Categories: Edit and a More menu (R5)

**Files:**

- Create: `apps/web/src/components/dashboard/row-menu-keys.ts` (pure) and `apps/web/src/components/dashboard/row-menu.tsx`.
- Modify: `apps/web/src/app/dashboard/giving/sections/categories.tsx` `CategoryRow` (~:177-231) and `apps/web/src/app/dashboard/dashboard.css` (`.giving-category` ~:9790, plus `.row-menu*`).
- Test: `apps/web/test/row-menu-keys.test.mjs`.

**Interfaces:**

- Consumes: `GIVING_COPY.setup.categories.more` / `moreLabel` (Task 3).
- Produces:
  - `menuMove(disabled: readonly boolean[], from: number, key: string): number | null`:
    - `ArrowDown`/`ArrowUp` go to the next or previous enabled item, wrapping;
    - `Home`/`End` go to the first or last enabled item;
    - any other key gives `null`;
    - with no item enabled, it gives `null`.
  - `type RowMenuItem = { id: string; label: string; disabled?: boolean; onSelect: () => void }`.
  - `RowMenu({ text, label, items, disabled }: { text: string; label: string; items: RowMenuItem[]; disabled?: boolean }): JSX.Element`.

**Behaviour:**

- The menu button pattern, as in `apps/web/src/components/dashboard/hat-switcher.tsx`:
  - The button carries `aria-haspopup="menu"`, `aria-expanded` and `aria-controls`. Its visible text is `text` and its accessible name is `label`.
  - The menu is `role="menu"` with `aria-label={label}`, and the items are `role="menuitem"` buttons.
- Opening and moving:
  - Enter, Space or ArrowDown on the button opens the menu and focuses the first enabled item. ArrowUp focuses the last.
  - Disabled items carry `aria-disabled="true"` and are skipped by `menuMove`.
- Closing:
  - Escape closes the menu and focuses the button.
  - Tab closes it.
  - A click outside closes it.
  - Choosing an item closes the menu, focuses the button, then calls `onSelect`.
- Placement: the popover is right-aligned to the button and kept on screen at 390.

**In `CategoryRow`:**

- The keys become `Edit` (unchanged, `editLabel`) and `RowMenu` (`text={WORDS.more}`, `label={WORDS.moreLabel(name)}`). Its items are:
  - `up` (disabled when `first`) and `down` (disabled when `last`);
  - hide or show (by `category.hidden`);
  - `archive` and `remove` (Delete).
- Archive and Delete still open the existing confirmation group. When it opens, focus its `Yes` button. Cancel returns focus to the More button.
- Archived rows keep their single Delete button.
- CSS: `.giving-category` is `grid-template-columns: minmax(0, 1fr) auto` at every width, so the name and the hint take the whole row less two buttons. The keys never wrap the name.

- [ ] **Step 1: Write the failing tests** in `row-menu-keys.test.mjs`:
  - `arrows skip disabled items and wrap`: `menuMove([true,false,false,false,false], 4, 'ArrowDown') === 1` and `menuMove([true,false,false,false,false], 1, 'ArrowUp') === 4`.
  - `Home and End land on enabled items`: with `[true,false,false,false,true]`, `Home` gives `1` and `End` gives `3`.
  - `other keys and an all-disabled menu do nothing`: `'a'` gives `null`, and `menuMove([true,true], 0, 'ArrowDown') === null`.
- [ ] **Step 2: Run** `(cd apps/web && node --test test/row-menu-keys.test.mjs)`. Expected: FAIL.
- [ ] **Step 3: Implement** `menuMove`, `RowMenu`, the row and the CSS.
- [ ] **Step 4: Run** Step 2, then the web lint, typecheck and test set. Expected: PASS.
- [ ] **Step 5: Screenshots** (controller), 390 and 1440: the categories list (before and after, the before from `dev`), and the More menu open on a category.
- [ ] **Step 6: Commit** `fix(giving): category names get the row; actions are Edit and More`.

### Task 7: E2E, docs and the full check

**Files:**

- Modify: `tests/e2e/giving-setup.spec.ts`.
- Modify: `docs/superpowers/specs/2026-12-10-giving-get-ready-design.md`. Set the status line to "built (PR #n)".

**Interfaces:**

- Consumes: everything above. The locators come from the copy in Task 3.

- [ ] **Step 1: Update the spec file.**
  - Change the header comment: verification is no longer read only (this spec lifts G-R38).
  - In `register a church…`, replace the G-R38 block (~:126-134) with these checks:
    - The region `Get ready to take gifts` is visible. Its list items read, in order, `Organisation created`, `Your categories are ready`, `Send for verification`, `TipMe is checking` and `Verified`. The third has `aria-current="step"`.
    - The `Verification` region has the labels `Registered name`, `Registration number (CAC)`, `Contact person`, `Registration certificate (CAC)` and `Proof of authority to receive funds`.
    - `Send to TipMe` is disabled.
  - Keep the `Edit Offering` rename. Add the following:
    - Click `More for Sunday Offering`. The `menu` named `More for Sunday Offering` has the menuitems `Up`, `Down`, `Hide`, `Archive` and `Delete`. `Up` has `aria-disabled="false"` because the row is 2nd. `fits(page)` is true.
    - Press `Escape`. The menu is gone and `More for Sunday Offering` is focused.
    - Focus `More for Sunday Offering`, press `Enter`, then `ArrowDown`, then `Enter` on `Down`. Row 3's `strong` reads `Sunday Offering`.
    - `More for Tithe` → `Delete` shows the group `Delete Tithe` with `Yes`. `Cancel` restores the row and focuses `More for Tithe`.
    - For every row, `.giving-category__who`'s box width is at least 0.6 × the row's width. This is overflow and readability, so it is enforced, not `look()`.
  - Codes: keep the `toContainText`, and add `section(page, 'Codes').getByRole('link', { name: 'Send for verification' })` with `href` `#verification`.
  - New test `the owner sends for verification, with a wrong file refused first`, at both viewports:
    - Set up with `seedOrganisation({ owner: userId, status: 'pending' })`.
    - Filling in: fill the three fields, then `setInputFiles` `notes.txt` (`text/plain`) on `Registration certificate (CAC)`. The region shows `Choose a PDF, PNG or JPEG file.` and `Send to TipMe` stays disabled.
    - Upload a `%PDF-1.4` buffer for each required kind. Click `Send to TipMe` **without** `Save details`.
    - Afterwards, the region reads `TipMe is checking` and has no textbox. The checklist's `TipMe is checking` has `aria-current="step"`, and the Codes link reads `TipMe is checking`.
    - `SELECT state, registered_name FROM giving_verifications WHERE organisation_id = $1` gives `submitted` and the typed name.
  - New test `more needed: TipMe’s note comes first and the form opens again`:
    - Seed a pending organisation, and a `giving_verifications` row in `more_needed` with `staff_note` `Please send a clearer certificate.`, both names, and one `giving_documents` row per required kind. Write the SQL within `schema.ts`'s `givingVerifications`/`givingDocuments` checks.
    - The `Verification` region's first child `Slip` contains the note, the form follows, and `Send to TipMe` is enabled.
    - Go to `/dashboard/giving?org=<id>#verification`. `section(page, 'Verification')` is in the viewport.
  - New test `an HQ admin and a suspended organisation see no checklist`:
    - An `hq_admin` seat on a pending organisation: no `Get ready to take gifts` region, no `Registered name` field, the Verification region contains `Your organisation’s owner sends it for verification.`, and the Codes region has no link.
    - `seedOrganisation({ owner, status: 'suspended' })`: no checklist, and the Verification region reads `Paused by TipMe`.
  - Leave `expectAccessible` calls as they are. They are advisory by default.
- [ ] **Step 2: Check locally without running it** (e2e runs only on CI): `pnpm exec eslint tests/e2e/giving-setup.spec.ts && pnpm exec tsc -p tsconfig.tools.json --noEmit`. Expected: no errors.
- [ ] **Step 3: Run everything else, one suite at a time:**
  - `pnpm turbo run lint typecheck --filter='!@tipme/web'`
  - `pnpm --filter @tipme/web lint && pnpm --filter @tipme/web typecheck && pnpm --filter @tipme/web test`
  - `pnpm turbo run test --filter='!@tipme/web'`
  - `TIPME_TEST_DATABASE=tipme_test_lane4 node --test --test-concurrency=1 tests/integration/giving-ops-api.test.mjs`, then `tests/integration/notifications-api.test.mjs`
  - `pnpm format:check`

  Expected: 0 failures. Record each command and its pass, fail and skip counts for the PR body.

- [ ] **Step 4:** Run `rg -n -i "approved|licensed|regulated|bachs" apps/web/src/app/dashboard/giving apps/web/src/lib/giving/get-ready.ts`. Expected: no user-facing hit. The `'approved'` state literal in code is fine.
- [ ] **Step 5: Commit** `test(e2e): Giving setup sends for verification and uses the More menu`.
- [ ] **Step 6: PR to `dev`** (when the controller says). The body includes:
  - the screenshots from Tasks 4–6 at 390 and 1440, from `pr-assets/pr-<n>/`;
  - the migration number;
  - that Giving stays off in production;
  - that UI checks are advisory;
  - CI's e2e burn-in result for `giving-setup.spec.ts`.

---

## Rulings made in this plan (spec silent or ambiguous)

1. **Where the form lives.** The form is in the existing Verification section (`#verification`), not inside the checklist. Checklist step 3 and every R3 wait line link to `#verification`, using the step's own name ("Send for verification" / "TipMe is checking") as the link text.
2. **Owner only.** The verification API answers only the owner, so the checklist, the form and the linked wait lines are the owner's. HQ admins keep the read-only status plus "Your organisation’s owner sends it for verification.", with wait lines and no link.
3. **When Send is enabled.** "Enabled only when nothing is `missing`" also requires the registered name and the contact person, because `submitVerification` refuses without them. Send saves the typed details first.
4. **Notice link target.** Notices need the organisation id. They get a nullable `notifications.giving_organisation_id` (as `business_id` for `business_verified`) and `NotificationView.givingOrganisationId`. The kinds are `giving_verified` and `giving_more_needed`, sent to the owner only, like the email. A verified notice opens `/dashboard/giving?org=<id>`, and more needed opens `…#verification`.
5. **Re-uploads.** There is no delete route. A new upload of a kind adds a document, and the form shows the latest of each kind. The 10-document cap shows the API's own words.
6. **The "Verified" step.** It is never shown ticked. The checklist goes once the organisation is verified, and the Verification section then shows verified plus next steps (link and QR codes).
7. **Archived category rows** keep their single Delete button, with no More menu. Disabled menu items (Up on the first row, Down on the last) are skipped by the arrow keys.
8. **Screenshots** are taken by the controller against a local stack (not by a local e2e run, which the constraints forbid).
