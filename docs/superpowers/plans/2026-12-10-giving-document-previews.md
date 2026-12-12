# Giving: document previews and "Reveal details" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One reason and one fresh code show staff everything an organisation sent for verification: the full contact, the
contact person, the note on authority, and every document as a preview. An organisation's owner sees a preview of each
document from the moment the file is picked.

**Architecture:**

- **Staff side: web only.** The fresh-code window (5 minutes) already lets the existing `reveal` and `documents/:docId/open`
  routes serve one press.
- **API:** one owner-only GET for a saved document. A shared inline-document header helper. The bytes check moves into
  `@tipme/contracts`.
- **Web:** blob object URLs in `<img>`, or in an `<iframe>` (the browser's own PDF viewer). The CSP adds `frame-src 'self' blob:`.

**Tech Stack:** TypeScript strict; Zod contracts and copy (`packages/contracts`); Drizzle (`packages/database`); NestJS
(`apps/api`); Next.js App Router client islands (`apps/web`). Tests use `node --test` and Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-giving-document-previews-design.md` (approved by the owner 10 Dec). Read §5
(evidence) and §6 (calls) before Task 1.

## Global Constraints

- **Words.** Users never see the payment provider's name. No regulatory wording: never "approved", "licensed",
  "regulated", "insured" or "protected", and nothing here is a regulatory approval (`docs/00-DECISIONS.md`). Every new
  word lives in `packages/contracts/src/copy.ts`, and `packages/contracts/test/giving-copy.test.mjs` bans
  `/bachs|wallet|licen[cs]ed|regulated|approved|insured|protected/i` over it.
- **Public repo.** No secrets, IPs or real people. Test and example people are only Ada Okafor, Tobi Adeyemi and Grace Nwosu.
- **Never edit** `docs/00-DECISIONS.md`, `docs/agent/ACTIVE_TASK.md`, `docs/agent/HANDOFF.md`,
  `docs/design/DECISION-LOG.md` or `docs/design/redesign/README.md`.
- **Previews are never cached.** Both document routes send `Cache-Control: private, no-store`,
  `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'` and `Content-Disposition: inline`.
  The web keeps bytes only as in-memory object URLs and revokes them on unmount.
- **No PDF library and no new packages.** The browser's own viewer only.
- **Blob safety.** A preview `Blob` always takes its type from the document's listed `contentType` (in
  `GIVING_DOCUMENT_TYPES`), never from the response. When the response's content type differs from that, the preview fails.
- **Access.** The staff reveal and opens stay `private.view` with a fresh code and a reason, and every open is audited.
  The new owner route answers only the owner (`manage_verification_plan`). Anyone else gets
  `404 GIVING_ORGANISATION_NOT_FOUND`. With `giving` off it is an unknown path.
- **Accessibility.**
  - Every preview has a name: `alt` on an image, `title` on an iframe, a heading on a card, each from
    `DOCUMENT_PREVIEW_COPY.previewOf(kind)`.
  - **Open full size** is a real `<a>` reached by Tab, with a target at least 44 px tall (as `.giving-verification__links a`).
  - The preview box reserves its space (`aspect-ratio`), so the page doesn't jump.
- **Integration tests use lane 5.** Lanes 3–8 only, never 9, and avoid 6. Run one file at a time. `IT <file>` below means:
  `pnpm turbo run build --filter='!@tipme/web' && TIPME_TEST_DATABASE=tipme_test_lane5 node --test --test-concurrency=1 <file>`.
- **E2E runs on GitHub runners, not locally.** Locally, lint and typecheck the spec. CI's `e2e-burn-in` runs each changed
  spec 5 times. Follow `tests/e2e/AGENTS.md`: scope text to a region, hold network answers for in-between states, and
  answer `/v1/ops/events` and `/v1/me/events` with 204 when routing.
- **Screenshots.** Phone (390) and desktop (1440) screenshots are taken **once, by the controller, at the end** (Task 7).
  Task subagents take none.
- **UI checks.** During the redesign, axe and exact-look checks are advisory (`tests/e2e/ui-checks.ts`). Behaviour checks
  stay enforced.
- **Design.** Read `docs/design/DESIGN-CONSTITUTION.md` and its linked documents before UI work. Reuse `@tipme/ui`
  (`Button`, `Skeleton`, `Slip`, `StateLine`). Crisp, not a restyle.
- **No migration expected.** If one turns out to be needed (for example, the owner says yes to keeping file names; spec
  §7), it is `0151`. The Giving phase 2 branch may also take `0151`: whichever branch merges second renumbers its
  migration to the next free number and regenerates its journal entry and snapshot before merging. Deployed
  migrations are never edited.
- **Mac load.** At most 2 heavy builds or suites at once.
- **Commits** end with the builder's own `Co-Authored-By` trailer. Never `--no-verify`. Never bare `git stash`.

## Review Focus

1. **The code runs out between the reveal and the last document** (a slow network, near the 5-minute edge). Expected: the
   admin client asks for a code again for that open only. The reveal isn't repeated, nothing already shown is lost, and no
   second reason is asked for. Pinned in Task 4 (`revealDetails` unit test with a `FRESH_CODE_REQUIRED` open) and Task 2
   (API: an open after the window is `403 FRESH_CODE_REQUIRED`).
2. **A file whose name and type say PDF but whose bytes are something else** (for example an HTML page renamed `.pdf`).
   Expected: refused in the browser before any preview or upload, with "Choose a PDF, PNG or JPEG file.". The API refuses
   it too (400). Pinned in Task 1 (`documentBytesMatch`), Task 4 (`checkPickedDocument`) and Task 6 (e2e).
3. **A browser with no inline PDF viewer** (Android Chrome: `navigator.pdfViewerEnabled === false`). Expected: a PDF
   card naming the document, with Open full size. Never an empty frame or a surprise download in the page. Pinned in
   Task 4 (`previewShape`) and Task 5 (e2e at 390 with the flag false).
4. **An upload that fails after the preview showed** (offline, `GIVING_DOCUMENT_LIMIT`). Expected: the new preview goes,
   the earlier saved document's preview (if any) comes back, and the error line shows. Pinned in Task 6 (e2e: hold the
   upload, then answer 409).
5. **One document of two fails to open** (deleted from the bucket, 404). Expected: the contact and the other document
   still show. The failed box says so, with Try again, and a retry is a new audit entry with the same reason. Pinned in
   Task 4 (unit) and Task 5 (e2e: route one open to 404).

---

### Task 1: Contracts: the bytes check, and the words

**Files:**

- Modify: `packages/contracts/src/giving.ts` (after `GIVING_DOCUMENTS_PER_VERIFICATION`, ~:331).
- Modify: `packages/contracts/src/copy.ts`:
  - Add `DOCUMENT_PREVIEW_COPY` and `OPS_GIVING_DETAILS_COPY` after `GIVING_COPY`.
  - Add `GIVING_COPY.setup.verification.caption` and `captionSaved` (~:601).
- Modify: `apps/api/src/giving/giving-verification.controller.ts`: delete `looksLike` and use `documentBytesMatch`.
- Test: `packages/contracts/test/giving-documents.test.mjs` (new) and `packages/contracts/test/giving-copy.test.mjs`.

**Interfaces:**

- Produces:
  - `documentBytesMatch(type: GivingDocumentType, bytes: Uint8Array): boolean`, exported from `@tipme/contracts`.
    It is true when the bytes start with the type's signature: PDF `25 50 44 46 2D`, PNG `89 50 4E 47 0D 0A 1A 0A`,
    JPEG `FF D8 FF`.
  - `DOCUMENT_PREVIEW_COPY` (both sides):
    - `previewOf(kind: string)` gives `` `${kind}, preview` ``.
    - `openFullSize` is `'Open full size'`.
    - `openFullSizeOf(kind: string)` gives `` `Open full size: ${kind}` ``.
    - `pdfCard` is `'PDF'`.
    - `noViewer` is `'This browser can’t show a PDF here. Open it full size to read it.'`.
    - `loading(kind: string)` gives `` `Loading ${kind}…` ``.
    - `failed` is `'Couldn’t show this document.'`.
    - `tryAgain` is `'Try again'`.
  - `OPS_GIVING_DETAILS_COPY` (staff):
    - `reveal` is `'Reveal details'`.
    - `field` is `'Why do you need these details?'`.
    - `submit` is `'Reveal'`.
    - `hint` is `'Shows the full contact, the contact person, the note on authority and the documents. Recorded in the audit log with your name, the time and your reason; each document opened is its own entry.'`.
    - `shown` is `'Shown because you gave a reason. Each is in the audit log.'`.
    - `needsPermission` is `'Hidden. Revealing it needs the private details permission.'`.
    - `verificationHidden` is `'The contact person, the note on authority and the documents show when you reveal details.'`.
    - `contactPerson` is `'Contact person'`.
    - `authorityNote` is `'Note on authority'`.
    - `documents` is `'Documents'`.
    - `noDocuments` is `'No documents sent.'`.
  - `GIVING_COPY.setup.verification.caption(name: string, size: string)` gives `` `${name} · ${size}` ``.
  - `GIVING_COPY.setup.verification.captionSaved(kind: string, size: string, date: string)` gives
    `` `${kind} · ${size} · added ${date}` ``.

- [ ] **Step 1: Write the failing tests.**
  - In `giving-documents.test.mjs`, `documentBytesMatch knows each type by its first bytes`:
    - `documentBytesMatch('application/pdf', Buffer.from('%PDF-1.4\n'))` is true.
    - The 1×1 PNG `Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')` matches `'image/png'`.
    - `new Uint8Array([0xff, 0xd8, 0xff, 0xe0])` matches `'image/jpeg'`.
    - `Buffer.from('<html><script>')` matches none of the three.
    - A PNG's bytes don't match `'application/pdf'`.
    - An empty `Uint8Array` matches nothing.
  - In `giving-copy.test.mjs`:
    - Extend the ban test to `everyString(DOCUMENT_PREVIEW_COPY)` and `everyString(OPS_GIVING_DETAILS_COPY)`.
    - Add exact asserts: `OPS_GIVING_DETAILS_COPY.reveal === 'Reveal details'`,
      `DOCUMENT_PREVIEW_COPY.openFullSizeOf('Registration certificate (CAC)') === 'Open full size: Registration certificate (CAC)'`,
      and `GIVING_COPY.setup.verification.caption('proof.pdf', '240 KB') === 'proof.pdf · 240 KB'`.
- [ ] **Step 2: Run** `pnpm --filter @tipme/contracts build; node --test packages/contracts/test/giving-documents.test.mjs packages/contracts/test/giving-copy.test.mjs`. Expected: FAIL (the build fails on the missing exports, or the tests fail).
- [ ] **Step 3: Implement** `documentBytesMatch` and the copy, as in Interfaces. In the API controller, replace
      `looksLike(type, bytes)` with `documentBytesMatch(type, bytes)` (a `Buffer` is a `Uint8Array`) and delete `looksLike`.
- [ ] **Step 4: Run** Step 2 again, then `pnpm --filter @tipme/api typecheck && IT tests/integration/giving-ops-api.test.mjs`.
      Expected: PASS. The existing upload refusals (`fix round 1 (M4)` and the wrong-bytes 400s) still pass.
- [ ] **Step 5: Commit** `feat(giving): shared document bytes check and preview words`.

### Task 2: API: the owner's document route, and one code for the whole reveal

**Files:**

- Create: `apps/api/src/giving/document-response.ts`.
- Modify: `apps/api/src/ops/giving.controller.ts`:
  - `open()` (~:322) uses the helper.
  - Rewrite the class doc comment and the `settings()` comment's TODO(O1) to say that G-R41 is lifted for viewing (10 Dec).
- Modify: `apps/api/src/giving/giving-verification.controller.ts`: add `GET documents/:docId`.
- Modify: `packages/database/src/operations/giving-verification.ts`: add `givingDocumentForOwner`. It is exported
  already through `packages/database/src/index.ts:110`.
- Modify: `docs/runbooks/admin-roles.md` (the two Giving rows, ~:129–130): "Reveal details" opens the documents too, and
  each open is audited.
- Regenerate: `docs/api/openapi.json` (`pnpm --filter @tipme/api build && pnpm api:openapi`).
- Test: `packages/database/test/integration/giving-verification.test.mjs` and `tests/integration/giving-ops-api.test.mjs`.

**Interfaces:**

- Consumes: `GivingDocumentType` (contracts).
- Produces:
  - `sendDocumentInline(response: Response, document: { contentType: GivingDocumentType; bytes: Buffer }): void`. It sets
    status 200, the four headers in Global Constraints and `Content-Type`, then ends with the bytes.
  - `givingDocumentForOwner(db: Database, input: { userId: string; organisationId: string; documentId: string }, store?: PhotoStore): Promise<{ contentType: GivingDocumentType; bytes: Buffer }>`.
    - It checks `givingAdminOf(db, userId, organisationId, NEED)` first, then reads a document of any of the
      organisation's verifications, from Postgres or from the bucket (as `openGivingDocument`).
    - It throws `GIVING_DOCUMENT_NOT_FOUND` for a malformed id, a document of another organisation, or missing bytes.
    - It writes no audit row.
  - The route is `GET /v1/me/giving/organisations/:id/verification/documents/:docId`, with the class's existing guards. A
    `docId` that isn't a UUID gets `404 GIVING_DOCUMENT_NOT_FOUND`.

- [ ] **Step 1: Write the failing database test.** In `giving verification and staff review`, add subtest `the owner
reads their own document back as sent; no one else can, and nothing is audited`:
  - Ada adds a PDF. `givingDocumentForOwner` returns `{ contentType: 'application/pdf', bytes: PDF }`.
  - It does the same with the file's in-memory `store` (the bucket path).
  - An `hq_admin` seat gets `NOT_A_GIVING_ADMIN` (via `errorOf`).
  - The document id under another organisation Ada owns gets `GIVING_DOCUMENT_NOT_FOUND`.
  - `SELECT count(*) FROM audit_events` and `SELECT count(*) FROM giving_audit_events` don't change.
- [ ] **Step 2: Write the failing API tests** in `giving-ops-api.test.mjs`:
  - `the owner reads a saved document inline, never cached; others get 404`:
    - After `sent()`, Ada's GET of the certificate is 200, with `content-type: application/pdf`, `cache-control` matching
      `/no-store/`, `x-content-type-options: nosniff`, `content-security-policy: default-src 'none'`,
      `content-disposition` matching `/^inline/`, and body bytes equal to `PDF`.
    - Another signed-in person gets 404 `GIVING_ORGANISATION_NOT_FOUND`.
    - `documents/not-a-uuid` gets 404 `GIVING_DOCUMENT_NOT_FOUND`.
  - `one fresh code covers the reveal and every document open; each open is its own audit entry with the same reason`:
    - A `private.view` staffer, signed in once with a code, gets 200 for `POST …/reveal` and for both `…/open` calls,
      each with `{ reason: REASON }`.
    - `SELECT action, reason FROM audit_events WHERE action IN ('giving.reveal','giving_document.open') ORDER BY created_at`
      gives 3 rows: one `giving.reveal` and two `giving_document.open`, all with `REASON`.
    - Then `UPDATE ops_sessions SET last_totp_at = now() - interval '6 minutes' WHERE user_id = $1`, and the next open is
      403 `FRESH_CODE_REQUIRED`.
  - Add `['GET', \`/v1/me/giving/organisations/${org.id}/verification/documents/${randomUUID()}\`, ada.cookie]`to the`with giving off` route list.
- [ ] **Step 3: Run** `IT packages/database/test/integration/giving-verification.test.mjs`, then
      `IT tests/integration/giving-ops-api.test.mjs`. Expected: FAIL for the owner's route (404 unknown path) and the missing
      function. The "one code" test should already PASS: it pins today's 5-minute window (spec §5) and needs no API change,
      so record that result.
- [ ] **Step 4: Implement** `givingDocumentForOwner`, `sendDocumentInline` and the route. Switch `open()` to the helper.
      Update the comments and the runbook rows.
- [ ] **Step 5: Run** Step 3 again, plus `pnpm --filter @tipme/api lint typecheck` and `pnpm api:openapi` (check the diff
      shows only the new path). Expected: PASS.
- [ ] **Step 6: Commit** `feat(giving): owner reads a saved verification document; one code covers a reveal`.

### Task 3: Web CSP: allow blob: frames

**Files:**

- Modify: `apps/web/src/lib/security-headers.ts` `contentSecurityPolicy`.
- Test: `apps/web/test/security-headers.test.mjs`.

**Interfaces:**

- Produces: when `frames` is false, the policy has `frame-src 'self' blob:`. The public page keeps
  `frame-src <STUDIO_EMBED_ORIGINS>` unchanged. Every other directive is unchanged. Update the doc comment to cite spec §6.5.

- [ ] **Step 1: Change the tests first.**
  - In `the CSP frames only the allow-listed embed origins…`, the "elsewhere" policy now has
    `frame-src` equal to `["'self'", 'blob:']`, and `default-src` stays `["'self'"]`.
  - In `framing changes nothing else in the policy`, delete `frame-src` from both maps before `deepEqual`.
  - Keep the asserts `object-src 'none'`, `frame-ancestors 'none'`, and no embed origin outside the public page's `frame-src`.
- [ ] **Step 2: Run** `cd apps/web && node --test test/security-headers.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** Step 2 again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): allow blob: frames for document previews`.

### Task 4: Web lib: fetching files, the preview rules, and the reveal sequence

**Files:**

- Modify: `apps/web/src/lib/session-client.ts`: add `apiFetchFile`.
- Modify: `apps/web/src/lib/ops-staff-api.ts`: add `opsFetchFile`.
- Modify: `apps/web/src/lib/giving/ops-api.ts`: add `openOrganisationDocument`. Delete `revealOrganisationContact` and
  add `revealOrganisationDetails` (same call, renamed).
- Modify: `apps/web/src/lib/giving/setup-api.ts`: add `loadGivingDocument`.
- Create: `apps/web/src/lib/giving/document-preview.ts` and `apps/web/src/lib/use-object-url.ts`.
- Test: `apps/web/test/giving-document-preview.test.mjs` (new).

**Interfaces:**

- Consumes: `documentBytesMatch` and the copy (Task 1); `documentProblem` and `latestDocument` (`lib/giving/get-ready.ts`).
- Produces:
  - `type FileResult = { ok: true; blob: Blob; contentType: string } | { ok: false; status: number; code: string }`.
  - `apiFetchFile(path: string, init?: { method?: 'GET' | 'POST'; body?: unknown }): Promise<FileResult>`.
    - It sends with `credentials: 'include'` and `cache: 'no-store'`.
    - A POST also sends `content-type: application/json` and `x-tipme-csrf: 1`.
    - It reads an error body's code as `sendWith` does, including `PREVIEW_REQUIRED`.
    - A network failure is `{ ok: false, status: 0, code: 'NETWORK' }`.
  - `opsFetchFile(path, init): Promise<FileResult>`. It wraps `apiFetchFile` in `withFreshCode` and returns focus as
    `opsFetch` does.
  - `openOrganisationDocument(organisationId: string, documentId: string, reason: string): Promise<FileResult>` calls
    `POST …/documents/:docId/open`.
  - `loadGivingDocument(organisationId: string, documentId: string): Promise<FileResult>` calls
    `GET …/verification/documents/:docId`.
  - In `document-preview.ts`:
    - `type PreviewShape = 'image' | 'pdf-frame' | 'pdf-card'`.
    - `previewShape(type: GivingDocumentType, pdfViewerEnabled: boolean | undefined): PreviewShape`. PNG and JPEG give
      `'image'`. A PDF gives `'pdf-frame'` only when the flag is exactly `true`, else `'pdf-card'`.
    - `framedPdfSrc(url: string): string` gives `` `${url}#toolbar=0&navpanes=0&view=FitH` ``.
    - `previewBlob(result: FileResult, expected: GivingDocumentType): Blob | null`. It gives null when the result failed,
      or when `result.contentType`, without its parameters, is not `expected`. Otherwise it gives
      `new Blob([result.blob], { type: expected })`.
    - `checkPickedDocument(file: File): Promise<{ ok: true; type: GivingDocumentType; blob: Blob } | { ok: false; problem: 'type' | 'size' }>`.
      It runs `documentProblem` first, then `documentBytesMatch` on `file.slice(0, 8)`. A bytes mismatch counts as
      `'type'`. The returned blob is `new Blob([file], { type })`.
    - `documentsToShow(documents: GivingVerificationDocument[]): { kind: GivingDocumentKind; document: GivingVerificationDocument }[]`
      gives the latest of each kind present, in `GIVING_DOCUMENT_KINDS` order.
    - `revealDetails(deps: { reveal: (reason: string) => Promise<SessionResult<OpsGivingContact>>; open: (documentId: string, reason: string) => Promise<FileResult> }, documents: GivingVerificationDocument[], reason: string, onDocument: (documentId: string, result: FileResult) => void): Promise<SessionResult<OpsGivingContact>>`.
      - It reveals first. A refused reveal is returned at once, and nothing is opened.
      - Otherwise it opens each document one after another, never in parallel, so that only one code prompt can show.
        It calls `onDocument` for each, whether it worked or failed, then returns the reveal's result.
  - In `use-object-url.ts`, `useObjectUrl(blob: Blob | null): string | null`. It creates the URL in an effect and revokes
    it when the blob changes or the component unmounts.

- [ ] **Step 1: Write the failing tests** (node, as `giving-get-ready.test.mjs` does):
  - `previewShape`: images in every case; a PDF with `true` gives `'pdf-frame'`; a PDF with `false` or `undefined` gives
    `'pdf-card'`.
  - `framedPdfSrc('blob:x/1') === 'blob:x/1#toolbar=0&navpanes=0&view=FitH'`.
  - `previewBlob`:
    - `{ ok: true, blob: new Blob(['%PDF-']), contentType: 'application/pdf; charset=binary' }` with `'application/pdf'`
      gives a Blob whose `.type === 'application/pdf'`.
    - `contentType: 'text/html'` gives null.
    - A failed result gives null.
  - `checkPickedDocument`:
    - `new File(['%PDF-1.4'], 'a.pdf', { type: 'application/pdf' })` gives ok, with `blob.type === 'application/pdf'`.
    - `new File(['<html>'], 'a.pdf', { type: 'application/pdf' })` gives `{ ok: false, problem: 'type' }`.
    - A 5 MB + 1 byte PDF gives `'size'`.
    - `text/plain` gives `'type'`.
  - `documentsToShow`: two certificates (the later `uploadedAt` wins), one proof and one other give
    `['registration_certificate', 'proof_of_authority', 'other']`, with the later certificate's id.
  - `revealDetails`, with fake deps that record calls:
    - (a) The order is reveal, then open(doc1), then open(doc2). Every call gets the same reason. The second open starts
      only after the first resolves (check with a deferred promise).
    - (b) A reveal answering `{ ok: false, status: 403, code: 'FRESH_CODE_REQUIRED' }` opens nothing and is returned.
    - (c) When the first open answers `{ ok: false, status: 404, code: 'GIVING_DOCUMENT_NOT_FOUND' }`, the second is still
      opened, and `onDocument` sees both.
    - (d) An open answering `FRESH_CODE_REQUIRED` is passed through as it is. The re-prompt lives in `opsFetchFile`, so
      the reveal is not repeated.
- [ ] **Step 2: Run** `cd apps/web && node --test test/giving-document-preview.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** everything in Interfaces. Update the one caller of `revealOrganisationContact` (the ops page)
      to `revealOrganisationDetails`, so the build stays green. Task 5 changes that screen.
- [ ] **Step 4: Run** Step 2 again, plus `pnpm --filter @tipme/web typecheck lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): fetch documents as files; preview rules and the reveal sequence`.

### Task 5: Staff screen: "Reveal details" with previews

**Files:**

- Create: `apps/web/src/components/giving/document-preview.tsx`.
- Modify: `apps/web/src/app/globals.css`: add `.doc-preview*` rules, shared by `/ops` and `/dashboard`.
- Modify: `apps/web/src/app/ops/giving/organisations/[organisationId]/page.tsx`: the Contact and Verification sections,
  and the TODO(O1) at ~:232.
- Modify: `apps/web/src/app/ops/giving/verifications/page.tsx` doc comment (~:43): the TODO now points to the organisation page.
- Test: `tests/e2e/giving-ops.spec.ts`.

**Interfaces:**

- Consumes: everything in Task 4; `DOCUMENT_PREVIEW_COPY`, `OPS_GIVING_DETAILS_COPY` and
  `GIVING_COPY.setup.verification.documentKinds`.
- Produces:
  - `DocumentPreview(props: { kindWords: string; contentType: GivingDocumentType; blob: Blob | null; state: 'loading' | 'ready' | 'failed'; caption?: string; onRetry?: () => void; children?: React.ReactNode }): JSX.Element`.
  - The root is `<figure className="doc-preview">` with a `<figcaption>` holding the caption and `children` (the owner's
    Replace button goes there).
  - `ready` draws one of the three shapes:
    - `'image'`: `<img alt={previewOf(kind)}>`.
    - `'pdf-frame'`: `<iframe title={previewOf(kind)} src={framedPdfSrc(url)}>`. No `sandbox`: Chrome's viewer won't run
      in one (spec §6.6).
    - `'pdf-card'`: a box with the text `pdfCard` and `noViewer`.
  - In every ready shape, `<a href={url} target="_blank" rel="noopener" aria-label={openFullSizeOf(kind)}>Open full size</a>` is shown.
  - `loading` is a `Skeleton` labelled `loading(kind)`.
  - `failed` is the `failed` text and a `tryAgain` `Button` (only when `onRetry` is given).
  - The shape reads `navigator.pdfViewerEnabled` after mount (so server and client render the same), and shows the
    skeleton until then.
  - CSS: the box is `aspect-ratio: 3 / 4` and `width: min(100%, 15rem)`. The image uses `object-fit: contain`, and the
    link is `min-height: 44px`. On desktop, previews sit in a grid of `repeat(auto-fill, minmax(12rem, 1fr))`. Use only
    tokens from `@tipme/ui/tokens.css`.
- Screen behaviour:
  - Contact section:
    - With `private.view`: `ReasonAction open={reveal} field={field} submit={submit} hint={hint}`.
    - Without it: `needsPermission`.
    - After the reveal: the contact facts as today, but no contact person (it moves to Verification), then `shown`.
  - Verification section:
    - Before the reveal it adds the line `verificationHidden`.
    - After the reveal it adds the facts `contactPerson` and `authorityNote` (`—` when null), then an `<h3>{documents}</h3>`.
    - Then a `DocumentPreview` for each of `documentsToShow(verification.documents)`, captioned
      `captionSaved(kind, documentSize(size), dateOf(uploadedAt))`, or `noDocuments` when there are none.
    - `onSubmit` calls `revealDetails`, with the open bound to `openOrganisationDocument(organisationId, …)`. It keeps the
      reason in component state for `onRetry`, which calls `openOrganisationDocument` again. A refused reveal returns
      `givingRefusal(result, 'see it')`, as today.

- [ ] **Step 1: Write the failing e2e test** in `giving-ops.spec.ts`, inside the viewport loop:
      `staff reveal details once: contact, contact person, note and documents as previews, each opened document audited`.
  - Seed with a new helper `sentOrganisationWithDocuments()`. It is `sentOrganisation()`, plus `contact_person = 'Grace
Nwosu'` and `authority_note = 'Church secretary, named in the minutes.'` on the verification, plus two
    `giving_documents` rows (`bytes` set; `uploaded_by` = owner):
    - `registration_certificate`, `application/pdf`, a one-page PDF. Build it in the spec as the design's evidence script
      does, or store a small fixture under `tests/e2e/fixtures/`.
    - `proof_of_authority`, `image/png`, the 1×1 PNG from Task 1.
  - `page.addInitScript`: at 390, `navigator.pdfViewerEnabled` is `false`; at 1440, `true` (via `Object.defineProperty`).
  - Run `enrolOwner`, then `codeWentStale(owner)`, then open the organisation, then click **Reveal details**. Fill
    `Why do you need these details?` with REASON and click **Reveal**.
  - The dialog `Enter a fresh code` appears **once**. Fill it with `codeFor(owner)`, then Continue.
  - After Continue, `expect(prompt).toHaveCount(0)`. Once both previews have loaded, assert `toHaveCount(0)` again:
    no second prompt came for the opens.
  - The Verification region shows `Grace Nwosu` and `Church secretary, named in the minutes.`.
  - The PNG: `getByRole('img', { name: 'Proof of authority to receive funds, preview' })` is visible, and its
    `naturalWidth` is greater than 0.
  - The PDF:
    - At 1440, `locator('iframe[title="Registration certificate (CAC), preview"]')` has `src` matching `/^blob:.*#toolbar=0/`.
    - At 390 there is no iframe, and the region contains `noViewer`.
  - Each `getByRole('link', { name: /^Open full size: / })`:
    - There are 2, each `href` matches `/^blob:/`, and each bounding box height is at least 44.
    - Pressing Tab from **Reveal** reaches the first link: press Tab until it is focused, at most 10 presses.
  - SQL: `audit_events` for this organisation's `giving.reveal` (subject = org) and `giving_document.open` (subject in
    the two ids) gives 1 + 2 rows, all with REASON.
  - `leaveQueue(org.organisationId)` runs in `finally`.
- [ ] **Step 2: Add the one-fails case** `one document that can't be opened says so; the rest still show`.
  - `page.route` the PNG's `/open` to answer 404 `{"error":{"code":"GIVING_DOCUMENT_NOT_FOUND"}}`. Also answer
    `/v1/ops/events` with 204.
  - Expected: the contact and the PDF preview show, and the PNG box shows `Couldn’t show this document.` and a
    `Try again` button.
  - Then unroute and click Try again. The image shows, and there are now 2 `giving_document.open` rows for the PNG, both
    with REASON.
- [ ] **Step 3: Adjust the existing test** `staff without giving.manage…`, or add a short one: a staffer with
      `search.view` only sees `needsPermission` and no `Reveal details` button.
- [ ] **Step 4: Typecheck and lint the spec** (`pnpm exec tsc -p tsconfig.tools.json` and
      `pnpm exec eslint tests/e2e/giving-ops.spec.ts`). Expected: the spec compiles. The new test would fail if run, because
      the screen still says "Reveal contact".
- [ ] **Step 5: Implement** `DocumentPreview`, the CSS and the screen changes.
- [ ] **Step 6: Run** `pnpm --filter @tipme/web typecheck lint test`. Push the branch and let CI's `e2e-burn-in` run
      `giving-ops.spec.ts` 5 times. Expected: PASS. Fix and repeat on the runners, never locally.
- [ ] **Step 7: Commit** `feat(ops): Reveal details shows what an organisation sent, documents as previews`.

### Task 6: Organisation screen: preview on pick, and after save

**Files:**

- Create: `apps/web/src/lib/giving/use-document-blobs.ts`.
- Modify: `apps/web/src/app/dashboard/giving/sections/verification-form.tsx` (`upload`, ~:136; the document list,
  ~:213–295).
- Modify: `apps/web/src/app/dashboard/giving/sections/verification.tsx` (the sent/verified list, ~:117–160).
- Test: `tests/e2e/giving-setup.spec.ts` and `apps/web/test/giving-document-preview.test.mjs`.

**Interfaces:**

- Consumes: `DocumentPreview` (Task 5); `checkPickedDocument`, `loadGivingDocument` and `previewBlob` (Task 4).
- Produces:
  - `useDocumentBlobs(organisationId: string, documents: GivingVerificationDocument[]): { blobOf(id: string): Blob | null; stateOf(id: string): 'loading' | 'ready' | 'failed'; keep(id: string, blob: Blob, name?: string): void; nameOf(id: string): string | undefined; retry(id: string): void }`.
    - Kept blobs are never fetched again.
    - Missing ones load one at a time through `loadGivingDocument` and `previewBlob(…, doc.contentType)`.
    - It forgets ids that are no longer in `documents`.
  - Its pure core goes in `document-preview.ts` and is unit-tested: `nextToLoad(documents, known: ReadonlySet<string>): string | null`.
    It gives the first id in `documentsToShow` order that isn't known.
- Form behaviour, per required kind:
  - The picked file goes through `checkPickedDocument`. A refusal shows the existing `wrongType` or `tooBig` and no preview.
  - On ok, a pending preview shows at once: `state 'ready'`, captioned `caption(file.name, documentSize(file.size))`,
    and the upload starts.
  - On success, call `keep(documentId, blob, file.name)` before `reread()`.
  - On failure, drop the pending preview: the latest saved one (if any) shows again, and `refuse(...)` shows the error
    line as today.
  - Captions use `caption(nameOf(id), size)` when the name is known in this session, else `captionSaved(kind, size, date)`.
  - The Replace or Choose button moves into the `DocumentPreview` children when there is a preview. Keep its id,
    `aria-labelledby` and its name pattern `^(Choose a file|Replace file) <kind>$`.
  - The sent/verified list in `verification.tsx` renders a `DocumentPreview` per sent document instead of the
    `uploaded(...)` line, with no Replace.
  - Leave `WORDS.uploaded` in the copy only if something still uses it. Otherwise delete it, and its test assert, in
    this task.

- [ ] **Step 1: Write the failing unit test**, `nextToLoad gives the next document without a preview, in display order`.
      With certificate, proof and other, and a known set holding the certificate, it gives the proof's id. With all known,
      it gives null.
- [ ] **Step 2: Write the failing e2e changes** in `the owner sends for verification, with a wrong file refused first`:
  - Pick `{ name: 'fake.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<html>not a pdf</html>') }` for the
    certificate. Expected: `Choose a PDF, PNG or JPEG file.` and no `img` or `iframe` in the Verification region.
  - Hold `**/verification/documents?kind=proof_of_authority` with `page.route`, then pick
    `{ name: 'proof.png', mimeType: 'image/png', buffer: <1×1 PNG> }`.
    - **Before** releasing it: `getByRole('img', { name: 'Proof of authority to receive funds, preview' })` is visible,
      and `proof.png · 1 KB` shows.
    - Release it with `route.continue()`.
  - Pick the PDF certificate as today (`document.pdf`).
  - Then `page.reload()`, before Send: the proof's image preview is visible again, loaded from the owner route, and
    captioned `Proof of authority to receive funds · 1 KB · added <date>`.
  - The Send flow continues as today. After sending, the "TipMe is checking" view still shows both previews and no
    Replace button.
- [ ] **Step 3: Add the failed-upload case**, `an upload that fails takes its preview away and says why`:
  - With a certificate already saved, `page.route` the next certificate upload to answer 409
    `{"error":{"code":"GIVING_DOCUMENT_LIMIT"}}`.
  - Pick a new PNG. Its preview shows while the upload is held.
  - When the 409 comes back, the error line shows, and the earlier certificate's preview (by its caption) is back.
- [ ] **Step 4: Run** `cd apps/web && node --test test/giving-document-preview.test.mjs` (expected: FAIL), then lint and
      typecheck the spec.
- [ ] **Step 5: Implement** the hook and the screen changes.
- [ ] **Step 6: Run** the unit test (PASS) and `pnpm --filter @tipme/web typecheck lint test`. Push, and let CI burn in
      `giving-setup.spec.ts`. Expected: PASS.
- [ ] **Step 7: Commit** `feat(giving): organisations see a preview of each document, before and after upload`.

### Task 7: Whole-branch checks, real browsers, screenshots (controller)

**Files:** none new. PR body only.

- [ ] **Step 1: Run** the whole local gate:
  - `pnpm --filter @tipme/contracts test`.
  - `pnpm --filter @tipme/web test lint typecheck`.
  - `pnpm --filter @tipme/api lint typecheck`.
  - `IT tests/integration/giving-ops-api.test.mjs`.
  - `IT packages/database/test/integration/giving-verification.test.mjs`.

  Expected: all PASS. Record each command and its result.

- [ ] **Step 2: Manual browser check on staging or a local lane build**, with test data only. Record what each browser shows:
  - Desktop Chrome and Firefox: the PDF frame shows page 1, and Open full size opens a new tab.
  - Desktop Safari: the frame, or the card if `pdfViewerEnabled` is false.
  - A real iPhone (Safari): page 1 as a still image, and Open full size opens the PDF.
  - Android Chrome: the card, and Open full size opens or downloads the file.

  If Safari shows an empty frame while `pdfViewerEnabled` is true, stop and report it. Don't add a library.

- [ ] **Step 3: Screenshots (the controller, once).**
  - Ops organisation page after Reveal details.
  - The owner's form with one preview pending and one saved.
  - The owner's sent view.

  Take each at 390 and 1440, with Ada Okafor, Tobi Adeyemi and Grace Nwosu only. Put them on the `pr-assets` branch under
  `pr-<n>/` and show them in the PR body.

- [ ] **Step 4: Commit** any fixes from Steps 1–3 and open the PR to `dev`. Its body has the commands run, the manual
      browser results, the screenshots, and "G-R41 lifted for viewing documents (owner, 10 Dec)".

---

## Self-review

- **Spec coverage.**
  - G1 (one reveal, previews, Open full size, per-document audit with one reason): Tasks 2, 4 and 5.
  - G2 (preview on pick, owner route, caption, Replace, sent view): Tasks 2 and 6.
  - G3 (no library, no cache): Global Constraints, the headers in Task 2 and `useObjectUrl` in Task 4.
  - G4 (accessibility): Task 5's CSS and e2e asserts, and Task 6's names.
  - §5 evidence: the API window in Task 2, the CSP in Task 3, Safari in Task 7.
  - §6 calls: 1 → Task 2 test; 2 → Task 2 route; 3 → `sendDocumentInline`; 4 → Task 1; 5 → Task 3; 6 → Global
    Constraints, `previewBlob` and no `sandbox`; 7 → `documentsToShow`; 8 → Task 5 screen.
  - §7 owner question: no migration is planned; the merge-order rule is in Global Constraints.
- **Names are the same everywhere:** `documentBytesMatch`, `sendDocumentInline`, `givingDocumentForOwner`, `FileResult`,
  `apiFetchFile`, `opsFetchFile`, `openOrganisationDocument`, `revealOrganisationDetails`, `loadGivingDocument`,
  `previewShape`, `framedPdfSrc`, `previewBlob`, `checkPickedDocument`, `documentsToShow`, `revealDetails`,
  `useObjectUrl`, `DocumentPreview`, `useDocumentBlobs` and `nextToLoad`.
- **Review Focus:** each of the five lines has its test in its owning task: items 1, 2, 3 and 5 in Tasks 4 and 5,
  item 4 in Task 6.
- **Proportion.** The spec is about 140 lines and the plan is several times that, mostly test asserts. There are no
  function bodies beyond fixed values and copy.
