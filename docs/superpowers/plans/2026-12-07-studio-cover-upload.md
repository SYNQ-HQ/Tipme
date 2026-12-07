# Studio cover upload (draft until Publish) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** People upload, frame, replace and remove their cover photo inside Page Studio, as a draft that goes live only on Publish.

**Architecture:**

- A new `studio_draft_covers` table and renditions table hold one draft cover per page, cut by the same code as `PUT /v1/me/cover`.
- New owner-only Studio routes write, forget and serve it.
- `publishStudio` swaps it onto the live cover inside its transaction; `discardStudioDraft` drops it.
- The Style tab hosts the existing `ImagePicker` (`kind="cover"`, both frames). The preview reads the draft, else the live cover, from private routes.

**Tech Stack:** NestJS API, Drizzle/Postgres, Next.js web, node:test, Playwright.

**Spec:** docs/superpowers/specs/2026-12-07-studio-cover-upload-design.md

## Global Constraints

**Branch and process**

- Branch feat/studio-cover-upload, stacked on feat/collect-trust (PR #384). The migration is **0145**; Ruling: #384 owns 0142–0144.
- Everything is behind `page_studio`. When it is off, every new route answers 404 via `StudioEnabledGuard`. It stays off in production.
- No second image pipeline. Reuse:
  - `readUpload`, `withSlot`
  - `framedCoverOf` / `framedCut` / `bandCut` from apps/api/src/profiles (cover.controller.ts, cover-renditions.ts, image-upload.ts)
  - the store, and the rendition sizes of `profile_cover_renditions`

  Extract shared helpers rather than copy them.

**Draft privacy**

- Never served publicly, never in a page render, revalidation or `profile.changed` before Publish.

**Limits (same as Settings)**

- 5 MB; `image/jpeg`, `image/png`, `image/webp`; 25 MP; 5 s decode; 2 concurrent; rate limit `avatars`.

**Exact copy**

- Status with a draft photo: `New cover · goes live when you publish.`
- Status with a draft removal: `Your cover photo will be removed when you publish.`
- Buttons: `Remove photo`, `Keep my live cover`
- Live cover changed after the draft (in Settings or by staff): `Your live cover changed after you chose this one. Publishing uses the one here.`
- Settings cover card note: `You have a new cover waiting in Page Studio. It goes live when you publish there.`
- Check notice: `${style.name} looks best with a cover photo. Add one under Cover.`
- Publish dialog summary items: `New cover photo` / `Cover photo removed`
- Preview cover accessible name: `Change cover photo`
- Errors and the limits line: reuse `photoErrors` and the Settings limits line verbatim.

**Repo rules**

- Users never see a payment provider name. No secrets or IPs (public repo).
- Integration and e2e on DB lanes 3–8 only, never 9.
- Every task ends with the FULL pre-push set: `scripts/hooks/pre-push` steps (format:check, lint, typecheck, scripts unit, turbo test for every package, web unit), plus `pnpm api:openapi --check` and the task's integration and e2e files. Rebuild contracts, database and api before integration tests.
- Commit trailer: `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never `--no-verify`, never bare `git stash`, never push.
- Raw SQL must not name `collection_mode` (guard test).

## Review Focus

1. **Publish swap atomicity:** a failure while making the draft files live (store copy, DB write) must leave the live cover and the draft exactly as they were. No half-replaced renditions, no deleted old files before commit.
2. **Draft leakage:** no public route, cache, OG image, revalidation or sitemap path can reach a draft cover, by URL guessing included. `me/studio-cover` must check ownership and version.
3. **Concurrency:**
   - two uploads at once leave one consistent draft (version bump under the page's Studio lock)
   - an upload racing a publish either lands in the published cover or stays as the next draft, never lost half-way
4. **Settings vs Studio:**
   - a live upload in Settings while a draft exists must not destroy the draft's files
   - publish applies the draft, and the editor shows the "changed in Settings" line
5. **Stale editor state:** after upload, remove, keep or discard, `coverKind`, `coverFraming`, the Check notice and the Publish/Discard state update without a reload.

---

### Task 1: Draft cover storage, publish swap and cleanup (database)

**Files:**

- Create: `packages/database/drizzle/0145_studio_draft_cover.sql` (+ journal and snapshot)
- Modify:
  - `packages/database/src/schema.ts`
  - `packages/database/src/operations/studio.ts` (`getMyStudio`, `publishStudio`, `discardStudioDraft`, `deleteStudioData`)
  - `packages/database/src/operations/covers.ts` (extract the live-cover write used by `setCover` / `removeCover`, so publish reuses it inside a tx)
  - `packages/contracts/src/studio-api.ts` (`MyStudio.draftCover`)
- Create: `packages/database/src/operations/studio-cover.ts`
- Test: `packages/database/test/integration/studio-draft-cover.test.mjs`

**Interfaces:**

- **Produces:**
  - `setStudioDraftCover(db, userId, { band, renditions, phoneFramed }, store): Promise<MyStudio>`: action `replace`, version bump, old draft files deleted after commit.
  - `markStudioCoverRemoval(db, userId, store): Promise<MyStudio>`: action `remove`, or no draft row at all when the live page has no photo.
  - `forgetStudioDraftCover(db, userId, store): Promise<MyStudio>`.
  - `myStudioDraftCoverFile(db, userId, { version, file }, store): Promise<{ bytes, type } | null>`: null unless the version is current.
  - `MyStudio.draftCover: { action: 'replace'; version: number; phoneFramed: boolean } | { action: 'remove' } | null`.
  - `coverFraming` and `context.coverKind` computed from the draft if present, else live.
  - "Has unpublished changes" includes a draft cover.

- [ ] **Step 1:** Write failing integration tests:
  1. `a Studio cover upload is a draft: the live cover is unchanged`: the public `coverFor` still returns the old version.
  2. `publishing applies the draft cover and removes the draft`: `cover_path` and version changed, renditions are the draft's, `phone_framed` is carried, no draft rows.
  3. `discard drops the draft cover and its files`: the store no longer has the keys.
  4. `a removal is published as no cover`.
  5. `removal with no live photo forgets the draft`.
  6. `a draft cover alone makes the page unpublished-changed and publishable`.
  7. `coverKind and coverFraming follow the draft`.
  8. `a failed swap rolls publish back`: inject a store that throws on copy; the live cover and draft are unchanged.
  9. `deleting Studio data, resetting or deleting the account removes the draft cover and files`.
  10. `two uploads at once leave one draft at the higher version`.
  11. `a Settings upload while a draft exists keeps the draft and its files`.
- [ ] **Step 2:** Run them. Expect FAIL: the functions are not exported.
- [ ] **Step 3:** Implement:
  - migration 0145 and schema: tables per spec §4.1, plain SQL, FK cascade
  - the operations above
  - the swap in `publishStudio`'s transaction: copy/move before commit, delete old files after commit
  - cleanup in discard, delete and reset
- [ ] **Step 4:** Run the tests. Expect PASS. Then run the full pre-push set.
- [ ] **Step 5:** Commit.

### Task 2: Studio cover routes (API, contracts, OpenAPI)

**Files:**

- Modify:
  - `apps/api/src/studio/studio.controller.ts`
  - `apps/api/src/profiles/cover.controller.ts` (extract the band/framed cut into a shared helper both controllers call)
  - `packages/contracts/src/studio-api.ts`
  - `docs/api/openapi.json` (regenerated)
- Test: `tests/integration/studio-cover-api.test.mjs`

**Interfaces:**

- **Consumes:** Task 1 operations.
- **Produces:**
  - `PUT /v1/me/studio/cover` (raw body; optional `?frames=1&wide=x,y,w,h&tall=x,y,w,h`, same parser `coverFramesQuery`) → `{ data: MyStudio, meta: { framed: boolean } }`
  - `POST /v1/me/studio/cover/remove` → `{ data: MyStudio }`
  - `DELETE /v1/me/studio/cover` → `{ data: MyStudio }`
  - `GET /v1/me/studio-cover/:version/:file` → private image, `Cache-Control: no-store`, `nosniff`, 404 unless the owner's current version

- [ ] **Step 1:** Write failing API tests:
  - each route's happy path
  - the switch off → 404 on all four
  - no session → 401; no CSRF → 403 on writes
  - 6 MB → `PAYLOAD_TOO_LARGE`; a GIF → `INVALID_IMAGE`
  - framed upload → `meta.framed: true` and `phoneFramed`
  - another user's version or file → 404; old version → 404
  - the 21st upload in an hour across `PUT me/cover` + `PUT me/studio/cover` → 429
  - publish via the existing route makes the public cover URL serve the new image; before publish it serves the old one
  - no `profile.changed` and no revalidation on draft writes (spy/stub as the existing studio tests do)
- [ ] **Step 2:** Run. Expect FAIL (404 route missing).
- [ ] **Step 3:** Implement the routes and the shared cut helper; regenerate OpenAPI (`pnpm api:openapi`).
- [ ] **Step 4:** Run. Expect PASS. Run the full pre-push set and `pnpm api:openapi --check`.
- [ ] **Step 5:** Commit.

### Task 3: Style tab cover picker, copy and editor state (web)

**Files:**

- Modify:
  - `apps/web/src/app/dashboard/studio/style-tab.tsx`
  - `style-tab-model.ts`
  - `use-studio-draft.ts` (cover actions; adopt `MyStudio` from cover responses, including `context` and `coverFraming`)
  - `publish-dialog.tsx`
  - `check-panel.tsx` (Show me on `cover-photo` opens the picker)
  - `packages/contracts/src/studio-check.ts` (notice copy)
  - `apps/web/src/components/account/cover-settings.tsx` (the waiting-in-Studio note, when `GET /v1/me/studio` reports a `draftCover`)
- Tests:
  - `apps/web/test/studio-cover-picker.test.mjs`
  - update `packages/contracts/test/studio-check.test.mjs`
  - update `apps/web/test/cover-frames.test.mjs`

**Interfaces:**

- **Consumes:** Task 2 routes; `ImagePicker` props (`kind`, `hasImage`, `tile`, `limits`, `onSave(picture, framing?)`, `frame`, `phoneFrame`, `status`, `error`, `buttonRef`).
- **Produces:**
  - `studio.cover.upload(picture, framing?)`, `studio.cover.remove()`, `studio.cover.keepLive()`
  - `coverPickerRef` (used by Task 4)
  - the model function `coverStatusLine(draftCover, liveHasPhoto, liveChangedAfterDraft): string | null`

- [ ] **Step 1:** Write failing unit tests:
  - the exact status lines and buttons for each of: no draft with live photo, no draft without photo, draft replace, draft remove
  - "Keep my live cover" hidden when there is no live photo and the draft is a replace
  - the Settings link removed from the Style tab
  - the framing nudge targets the picker
  - publish summary items
  - the Check notice copy
  - the "changed in Settings" line when the live cover version is newer than the draft's `created_at` (expose `liveCoverChangedAt` / draft `createdAt` in `MyStudio` if needed, and say so)
  - `coverKind` updated after an upload response
- [ ] **Step 2:** Run. Expect FAIL.
- [ ] **Step 3:** Implement. Overlap guard as Settings: if `meta.framed !== true` after a framed save, re-send the band.
- [ ] **Step 4:** Run. Expect PASS. Run the full pre-push set.
- [ ] **Step 5:** Commit.

### Task 4: Preview cover source and click-to-change (web)

**Files:**

- Modify:
  - `apps/web/src/app/dashboard/studio/studio-preview.tsx`
  - `preview-frame.tsx`
  - `preview-message.ts`
  - the studio-editor wiring (`studio-editor.tsx`)
- Test: `apps/web/test/studio-preview-cover.test.mjs`

**Interfaces:**

- **Consumes:** `MyStudio.draftCover`, `coverPickerRef` from Task 3.
- **Produces:**
  - Preview cover `src`:
    - `/v1/me/studio-cover/{version}/{file}` for a draft replace
    - no photo for a draft remove
    - else the owner's private live cover, also when the page is not live
  - The preview posts a `cover-clicked` message; the editor switches to Style, selects Your cover and opens the picker.

- [ ] **Step 1:** Write failing tests:
  - the source chooser for all four states, live or not live
  - the message handler opens the picker and selects Your cover
  - the cover box has the accessible name `Change cover photo` and is keyboard-activatable
- [ ] **Step 2:** Run. Expect FAIL.
- [ ] **Step 3:** Implement. Use the existing preview-message channel and origin checks; no new origins.
- [ ] **Step 4:** Run. Expect PASS. Run the full pre-push set.
- [ ] **Step 5:** Commit.

### Task 5: End-to-end, screenshots and docs

**Files:**

- Create: `tests/e2e/studio-cover-upload.spec.ts`
- Modify:
  - `docs/runbooks/` (the cover and Studio sections)
  - the spec's status line (built)

- [ ] **Step 1:** Write the e2e test (lane 5):
  1. A Pro page on Creator with no cover; the preview shows the gradient and the Check "1".
  2. Upload with both frames in Studio. The preview shows the photo, the notice is gone, and the public page still shows no photo.
  3. Publish. The public page shows the photo.
  4. Upload another and Discard changes. The public page is unchanged.
  5. Remove photo and Publish. The public page has no photo.
  6. Click the preview cover. The file chooser opens.
- [ ] **Step 2:** Run. Fix what fails in the code under test, not the test.
- [ ] **Step 3:** Screenshots, phone 390 and desktop 1440, fixture data:
  - `01-style-cover-picker`
  - `02-preview-draft-cover`
  - `03-publish-dialog`
  - `04-settings-waiting-note`

  Saved to the scratchpad path the controller gives.

- [ ] **Step 4:** Update the runbook: what a draft cover is, how it is published, discarded and cleaned up. Then run the full pre-push set.
- [ ] **Step 5:** Commit.
