# Giving: what an organisation sent, and document previews: design

Date: 10 Dec 2026. Status: **approved by the owner, 10 Dec** ("sure go on"). Builds on `2026-11-23-tipme-giving-design.md`
§6.2 and §6.7 and on `2026-12-10-giving-get-ready-design.md` (PR #432). Plan: `docs/superpowers/plans/2026-12-10-giving-document-previews.md`.
Nothing here is a regulatory approval (`docs/00-DECISIONS.md`). Never "approved", "licensed" or "regulated", and never the partner's name.

## 1. Intent and why

On staging the owner opened an organisation in /ops → Giving. The Verification section showed only where it stands, the
registered name, the registration number and when it was sent. The contact person and the note on authority sit behind
"Reveal contact" (ruling G-R28), and the documents aren't listed at all (phase 1 ruling G-R41, "no document review for
now"). On the organisation's side, a document shows only as "Registration certificate (CAC): 33 KB, added 10 Dec".
Owner: "Where's the data the organisation sent? When uploading the files, there should be a preview and not a bland file name."

The API already has what staff need: `POST /v1/ops/giving/organisations/:id/reveal` (contact, contact person, note on
authority) and `POST …/documents/:docId/open` (`private.view`, fresh code, reason in the body, audited
`giving_document.open`, inline bytes, `Cache-Control: private, no-store`, `nosniff`, `CSP default-src 'none'`). The staff
detail (`OpsGivingOrganisationDetail.verification.documents`) already lists each document's id, kind, type, size and date.
This is mostly a web change.

**This design lifts G-R41 for viewing documents (the owner's decision, 10 Dec).** Staff may see every document an
organisation sent. Verifying stays as it is: a serious action on `giving.manage`. The settings still don't let staff choose
which documents are required (the `giving-settings.ts` TODO(O1) is unchanged).

## 2. Goals

- **G1. Staff: one "Reveal details".** "Reveal contact" becomes **Reveal details**. One reason and one fresh code reveal:
  the full contact; the contact person and the note on authority (in Verification); and the documents as previews.
  - PNG and JPEG documents show as thumbnails.
  - PDFs show in the browser's own viewer in a framed box, with the first page visible.
  - Each preview has **Open full size** next to it.
  - Each document opened is its own audit entry (`giving_document.open`), and they all carry the same reason as the
    reveal (`giving.reveal`).
- **G2. Organisation: preview when a file is picked.** The preview is made in the browser from the local file, before it
  uploads. Once saved, the document keeps its preview through a new route that only that organisation's owner can call
  (as with the verification API today). A small caption sits under the preview, with **Replace file**. The "TipMe is
  checking" and "Verified" states show the same previews.
- **G3. No PDF library and no caching.** Only the browser's built-in viewer. Previews are never cached over HTTP
  (`no-store`). They exist only as in-memory object URLs while the page is open.
- **G4. Accessible.**
  - Every preview has a text name (`alt` or iframe `title`) naming the document.
  - **Open full size** is a real link, reachable by keyboard, and at least 44 px tall (as the Giving dashboard's links are).
  - Space for the preview box is reserved, so the page doesn't jump.

## 3. Non-goals

- No previews in the verifications queue (`/ops/giving/verifications`). It keeps its document count and has no open
  button. That page's TODO(O1) comment now points to the organisation page.
- Documents aren't made into a serious action (G-R2 stays provisional).
- No staff download button beyond what the browser's viewer offers.
- No change to which documents are required, to upload limits (5 MB; PDF, PNG or JPEG; 10 per submission) or to how
  documents are stored.
- No re-encoding or thumbnailing on the server.
- No migration expected. If the owner wants file names kept (§7), that needs one.

## 4. Approach (approved)

**Staff.** The ops organisation page keeps a single `ReasonAction` labelled **Reveal details**, where "Reveal contact"
was. On submit the web does this:

1. `POST …/reveal` with the reason. When the server answers `FRESH_CODE_REQUIRED`, the admin client shows its code prompt
   once and sends again.
2. Opens each document to show, one after another, with the same reason, through a new `opsFetchFile`. Each open is a
   POST, so each one is audited by the server.
3. Turns each answer into a `Blob` of the document's listed type and shows it through an object URL. Images go in an
   `<img>`. A PDF goes in an `<iframe src="blob:…#toolbar=0&navpanes=0&view=FitH">` when `navigator.pdfViewerEnabled`
   is `true`. Otherwise (Android Chrome, older browsers) it shows a PDF card. **Open full size** is
   `<a href="blob:…" target="_blank" rel="noopener">`.

If one document fails, its own box says so, with **Try again**, which re-opens it with the kept reason. A retry is a new
audit entry with the same reason. A refused reveal opens no document.

**Organisation.** In `VerificationForm`, the picked file is checked before anything shows: type, size, and its first
bytes (the same check the API makes). It then shows at once from `new Blob([file], { type })`. The upload runs as today.

- On success the in-memory blob is kept against the new document id.
- On failure the earlier document's preview (if any) comes back, with the error line.
- A document with no in-memory blob (after a reload, or in the sent/verified view) loads once from
  `GET /v1/me/giving/organisations/:id/verification/documents/:docId`. That route is owner only, with the same
  headers as the ops route.

**Shared.** `DocumentPreview` (`apps/web/src/components/giving/`) draws all three shapes (image, framed PDF, PDF card),
the caption, and the loading and failed states. A `useObjectUrl` hook creates each URL and revokes it on change or unmount.

### Alternatives considered

- **pdf.js thumbnails** (a canvas of page 1). The same look in every browser, Android included. But it adds about 1 MB
  of library and a worker, and it is a new package to register and keep patched. It also runs a PDF parser in our origin.
  Rejected: the owner said no PDF library.
- **Staff download only** (no previews, an "Open" per document). Smallest change and already allowed by the API, but it
  doesn't answer "where's the data": staff would still open files one at a time, each needing its own reason. Rejected.

## 5. What we found (evidence)

- **One code covers several requests.** `@FreshCode` (`apps/api/src/ops/fresh-code.guard.ts`) refuses only if the
  grant's `lastTotpAt` is older than `FRESH_CODE_WINDOW_MS` = 5 minutes (`packages/database/src/operations/ops-sessions.ts:18`,
  "One code covers sensitive actions in that grant for this long"). Entering a code sets `lastTotpAt = now`. So one
  prompt covers the reveal and every open that follows within 5 minutes. **No API change is needed for staff.** Plan
  Task 2 pins this in an integration test.
- **The web CSP blocks blob: frames today.** `frame-src` is absent on every page except the public profile, so frames
  fall back to `default-src 'self'`, and `'self'` doesn't match `blob:`. We checked this in Playwright Chromium 1.64 on
  10 Dec: with `default-src 'self'` the frame was refused ("violates … default-src 'self'"). With
  `frame-src 'self' blob:` it rendered the PDF in Chrome's viewer, and `object-src 'none'` didn't block it.
  `#toolbar=0&view=FitH` hid the toolbar. `img-src` already has `blob:`.
- **Mobile Safari** draws a framed PDF as its first page, as a still image (no scrolling in the frame). That is fine: Open
  full size shows the rest. Playwright's WebKit has no PDF viewer, so it couldn't prove Safari. Plan Task 7 includes a
  manual check on desktop Safari and a real iPhone.

## 6. Calls Claude made (the owner can overturn any)

1. **No staff API change.** The fresh-code window already lets one press do the whole reveal. A combined "reveal returns
   documents" endpoint, or a short-lived grant, would be more code and a new security surface for no gain.
2. **One small API addition:** the owner's `GET …/verification/documents/:docId`. It is a GET (the owner needs no reason,
   and the CSRF guard covers only writes). The organisation's own owner reading their own file isn't audited, as reading
   their verification isn't. It has no rate-limit bucket, the same as `GET …/verification`.
   Changed 10 Dec: per-person rate limit (`giving_document_read`, 120 an hour), see final review.
3. **One header helper** in the API, `sendDocumentInline`. Both routes use it, so the two routes' headers can't drift.
4. **The bytes check moves to `@tipme/contracts`** (`documentBytesMatch`), so the browser and the API check alike. That
   matters because the blob preview runs in our origin.
5. **`frame-src 'self' blob:` on every page**, not per route. Next.js keeps the CSP of the first page loaded across
   client navigations, so a per-route policy would fail after an in-app link. `blob:` URLs can only be made by our own
   scripts, which already run.
6. **Safety of blob previews.** They lose the API's `default-src 'none'` and inherit the page's policy instead. Three
   things stand in its place:
   - Each blob's type is set by us, from the allow-list, never taken from the response.
   - A response whose content type differs from the listed one is shown as failed.
   - The first bytes are checked at upload (server) and at pick (browser).
     PDF frames aren't sandboxed: Chrome won't run its viewer in a sandboxed frame.
7. **Staff see the latest document of each kind** (in `GIVING_DOCUMENT_KINDS` order), as the owner's form already does
   (`latestDocument`). Earlier re-sends aren't opened, so fewer files are opened and audited.
8. **Placement.** **Reveal details** stays in the Contact section, where "Reveal contact" was. The Verification section
   says what it will show until then.

## 7. Left to the builder, and open

- The builder chooses the exact box sizes, within the design constitution (`docs/design/DESIGN-CONSTITUTION.md`):
  portrait 3:4, at most about 240 px wide on a phone. Previews sit in a grid on desktop. Keep the app's current style.
- **Owner question: keep the original file name after a reload?** Nothing stores it today. While the page is open, the
  caption is "proof.pdf · 240 KB". After a reload it can only be "Registration certificate (CAC) · 240 KB · added 10 Dec".
  Keeping the name needs migration 0151 (a nullable `file_name`, cleaned and at most 120 characters). Names can contain
  people's names. **Recommendation: don't store it**, because the preview itself shows which file it is.
