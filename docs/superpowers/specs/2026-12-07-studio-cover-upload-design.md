# Cover photo upload inside Page Studio — design

Date: 7 Dec 2026 · Status: built (Tasks 1–5 on `feat/studio-cover-upload`); owner-approved direction ("Upload right inside Studio", "Draft until Publish"); details marked _Claude's call_ are open to correction.

## 1. Why

The Pages direction (owner's "TipMe Pages" board, 7 Dec 2026) is a page whose cover the person sets while designing it. Today the cover photo can only be uploaded in **Settings → cover**, and it changes the live page at once.

Studio offers only _how_ the cover shows: Your cover, Gradient or Plain. Stage, Horizon and Creator are photo-led, so without a photo they draw a gradient, and Check marks the cover with a notice ("… looks best with a cover photo. Add one in Settings."). People reach a box they cannot click and have to leave the editor.

## 2. Goals, non-goals, anti-goals

**Goals**

- Upload, frame (Wide and On phones), replace and remove the cover photo inside Studio's Style tab.
- The preview's cover box opens the same picker.
- **Draft until Publish** (owner, 7 Dec 2026):
  - A cover chosen in Studio is part of the draft. The live page keeps its current cover until Publish.
  - Discard changes throws the new cover away.
  - Removing the photo in Studio is also a draft change: it goes live on Publish.
- The Studio preview shows the draft cover, or the live one, even while the page is not live.

**Non-goals**

- No change to Settings' cover upload (it stays live at once), to cover designs or animations, or to avatar, name or bio.
- No stock or template photos: by the 28 Nov templates decision, people bring their own.

**Anti-goals**

- A draft cover is never public before Publish. No public route serves it, and it is not in any page render or cache.
- No second image pipeline: same limits, checks, re-encode, framing and rate limit as Settings.
- Publishing never leaves the live page without a cover it had because of a half-done swap.

## 3. Approaches considered

|     | Approach                                                                            | Trade-off                                                                                                                                                       | Outcome                       |
| --- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| A   | Live right away: reuse `PUT /v1/me/cover` from Studio                               | Smallest; but Discard and Publish don't cover it                                                                                                                | Not chosen                    |
| B   | **Draft cover stored beside the Studio draft, swapped onto the profile on Publish** | New storage, routes and swap; matches Studio's draft model                                                                                                      | **Chosen by owner**           |
| C   | Make the cover a Studio image (gallery pipeline) referenced by the document         | Reuses Studio images, but their crops, focal point and widths differ from the cover's band and 4:5 framing, and every cover renderer would need a second source | Rejected: two cover pipelines |

## 4. Design

### 4.1 Storage

**One draft cover per page:** table `studio_draft_covers`:

- `profile_id` is the primary key; FK to profiles, `ON DELETE CASCADE`.
- `action`: `'replace' | 'remove'`.
- `version`: integer, bumped on every new upload.
- `phone_framed`: boolean.
- `created_at`.

**Renditions:** table `studio_draft_cover_renditions`, same columns and sizes as `profile_cover_renditions` (wide 640/1080/1600, tall 480/720/960, plus the band). Stored through the same image store as the live cover: bytes or object key.

A `'remove'` row has no renditions.

### 4.2 API (all behind `page_studio`, `StudioEnabledGuard`; session + CSRF on writes)

**`PUT /v1/me/studio/cover`:** the same body and `?frames=1&wide=…&tall=…` query as `PUT /v1/me/cover`.

- Same limits (5 MB, JPEG/PNG/WebP, 25 MP, 5 s decode, 2 concurrent) and the same `framedCut`/`bandCut` code.
- Rate limit `avatars`.
- Writes or replaces the draft cover with `action='replace'` and returns `{ data: MyStudio, meta: { framed } }`.
- No revalidation and no `profile.changed` event, because nothing public changed.

**`POST /v1/me/studio/cover/remove`:**

- Records `action='remove'` and deletes any draft renditions.
- If the live page has no photo, the draft cover is simply forgotten.
- Returns MyStudio.

**`DELETE /v1/me/studio/cover`:** forget the draft cover, keeping the live one. Returns MyStudio.

**`GET /v1/me/studio-cover/:version/:file`:** owner-only and never cached, served like `me/studio-images`. `file` ∈ the rendition names.

**`GET /v1/me/cover`:** the owner's private live cover. It is already there; the preview uses it when the page is not live.

**`MyStudio`** gains `draftCover`:

- `{ action: 'replace', version, phoneFramed }`
- `{ action: 'remove' }`
- `null`

`coverFraming` and `context.coverKind` now describe **the cover the page would publish**: the draft if there is one, else the live one. _Claude's call_, so the nudge and Check talk about what Publish will show.

### 4.3 Publish and discard

**`publishStudio`**, in its existing transaction, after the check passes:

- **`replace`:** the draft's files become the live cover. This does what `setCover` does today:
  - bump `coverVersion`
  - upsert `profile_covers` with `phone_framed`
  - replace renditions
  - set `cover_path`
  - delete the old live files

  No re-encode. Then the draft rows are deleted.

- **`remove`:** what `removeCover` does. Then the draft row is deleted.
- **Failure:** if the swap fails, the whole publish rolls back, and the live page and draft stay as they were.
- **Files:** object-store moves or copies happen before commit, and old files are deleted only after commit. If a copy fails, publish fails with the usual error and nothing changes.

The existing revalidate and `profile.changed` after publish already cover the new cover.

**Changes to publish:** a draft cover alone counts as an unpublished change. The editor's "Published" or changed state, the Publish button and Discard all treat it like a document change.

**`discardStudioDraft`** deletes the draft cover and its files.

**`deleteStudioData`, account reset and account deletion** delete it too: FK cascade plus file cleanup.

**Settings changes the live cover while a draft cover exists:**

- Publish still applies the draft. _Claude's call_: the person chose it in the editor they are publishing from.
- Studio says so under the cover picker: "Your live cover changed after you chose this one. Publishing uses the one here." It does not name Settings: a staff removal changes the live cover too (`MyStudio.liveCoverChangedAt` later than `draftCover.createdAt`).
- The Settings cover card says: "You have a new cover waiting in Page Studio. It goes live when you publish there."

### 4.4 The editor

**Style tab, Cover section:** the choice of Your cover / Gradient / Plain stays as it is. With **Your cover** selected, below it:

- **The picker:** the existing `ImagePicker` with `kind="cover"`, `frame`, and `phoneFrame` (always on in Studio, since the editor has `access:'edit'`).
  - Its tile shows the draft cover, else the live one.
  - Its save calls `PUT /v1/me/studio/cover`, with the same overlap guard as Settings (`meta.framed`).
- **Status line:**
  - With a draft photo: "New cover · goes live when you publish."
  - With a draft removal: "Your cover photo will be removed when you publish."
- **Buttons:**
  - "Remove photo": calls `POST …/remove`.
  - With a draft: "Keep my live cover": calls `DELETE`. Shown only when a live photo exists or the draft is a removal.
- **Copy:** limits line and errors are the same strings as Settings (`photoErrors`, the limits line).
- **Links:** the top "Change your cover photo in Settings" link and the in-section Settings link are removed. The framing nudge now points at the picker's On phones frame instead of Settings.

**Preview:**

- **Image source:** the cover image comes from the draft cover's private route, then the live cover's private route.
- **Clicking the cover box** in the preview (phone or desktop):
  - switches to the Style tab
  - selects Your cover if needed
  - scrolls to and opens the picker's file chooser
  - is announced with an accessible name: "Change cover photo".
- **Draft removal:** the preview shows the style's no-photo cover.

**Check:**

- The `cover-photo` notice reads "`{Style}` looks best with a cover photo. Add one under Cover."
- Its "Show me" opens the picker.
- The notice uses the draft-or-live `coverKind` and updates as soon as an upload or removal returns. This fixes today's stale `context` after an upload elsewhere: the editor adopts `context` from every cover response.

**Publish dialog summary:** "New cover photo" or "Cover photo removed" when a draft cover exists.

**Undo:** does not cover the photo (_Claude's call_). Undo stays a document history. The photo has its own "Keep my live cover", and Discard changes clears it.

### 4.5 Moderation and privacy

- **Before Publish:** a draft cover is private, so there is no public exposure and no staff tool for it.
- **After Publish:** it is the live cover, and the existing Ops "remove image" applies.
- **Logs:** no file contents or EXIF. The re-encode strips metadata, as today.

### 4.6 Switch and rollout

- **Switch:** everything is behind `page_studio`, which **stays off in production**. When it is off, the new routes answer 404 and Settings is unchanged.
- **Plan:** photo covers stay free for every plan, as today.

## 5. Tests the build must have

**Integration:**

- upload → draft, live unchanged (public route still serves the old cover)
- publish swaps (public route serves the new one; the draft is gone)
- discard drops the draft and its files
- remove-on-publish
- Settings upload while a draft exists, then publish applies the draft
- framed vs band
- limits and 404 with the switch off
- rate limit shared with `avatars`
- delete and reset clean up
- publish rollback when the swap fails: live unchanged

**Web unit:**

- status lines
- buttons
- `coverKind` after upload
- publish-dialog summary
- the preview chooses the draft, then the live private source

**E2E (lanes 3–8):**

- upload in Studio with both frames: the preview shows it, the live page doesn't
- Publish: the live page shows it
- Discard
- the preview cover click opens the picker
- the Check notice clears after upload

**Screenshots:** phone 390 and desktop 1440 for the PR.
