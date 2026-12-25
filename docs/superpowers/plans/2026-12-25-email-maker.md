# Email maker, part 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff can send a designed email to every user, starting with the approved Christmas email.

**Architecture:** Announcements gain a third kind (`update`) with its own on-by-default switch, and three new draft fields (`template`, `picture`, `heading`). Greeting and Tips drafts are written in the same text box with a few line marks, which `packages/mail` parses into blocks and always draws as the poster letter. The person's name and number travel in each email's sealed data and are put in after parsing, so a name can never become a mark.

**Tech Stack:** TypeScript, zod, Drizzle/Postgres, NestJS, Next.js, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-25-email-maker-design.md`; picture `tipme-notes/email-maker/christmas-email-v2.png` (outside the repository).

**Execution:** one session, one branch (`feat/email-maker`), one draft PR into `dev`. The owner said "build it" on 25 Dec.

## Global Constraints

- Plain drafts, News and service notices render byte for byte as today (`classic-hashes.json`: new keys only).
- `update` reaches every live account with a confirmed email in the chosen audience unless `mail_preferences.updates` is false; checked when queueing and when sending. News stays opt-in.
- Settings label, exact: "Greetings, tips and updates from TipMe". Kind label: "For everyone".
- `{name}` and `{number}` only in the heading and text, never the subject, preview line or button.
- Never name the payment partner or claim an approval. No secrets or real addresses in tests.
- Nothing is sent, released or switched on by this work.

## Names used throughout

- Kinds `news | service | update`; mail type `member_update` (category `engagement`, preference `updates`, sender `news`, bulk).
- Templates `plain | greeting | tips`. Pictures `none | heart-present | home-present`, files `/email/heart-present.jpg`, `/email/home-present.png`.
- Marks, only in greeting and tips, one per line: `## Heading`; `1. Step`; `[card] label | big text | line` (line optional); `[number] value | label` (up to 3 in a row); `[picture] home-present`. A single line break inside a paragraph is kept.
- Settings field `updateEmails`; column `mail_preferences.updates`.

## Review Focus

1. A person with no page (business owner): "Merry Christmas." with no stray comma or `{name}`. (Task 2)
2. A name with `**`, `|`, `<b>`, `{number}` or 60 unbroken letters: shown as typed, never markup. (Task 2)
3. A staff typo (`{nmae}`, `[card] one`): refused before it can go to everyone. (Task 1)
4. Someone unsubscribes after approval, or turned off guides only: the first is skipped, the second still gets it. (Task 3)
5. An account is deleted midway: nobody else's number moves. (Task 3)

---

### Task 1: Contracts

**Files:** `packages/contracts/src/announcements.ts`, `packages/contracts/src/profiles.ts`; tests `packages/contracts/test/announcements.test.mjs`.

**Produces:** `ANNOUNCEMENT_TEMPLATES`, `ANNOUNCEMENT_TEMPLATE_WORDS`, `AnnouncementTemplate`, `ANNOUNCEMENT_PICTURES`, `ANNOUNCEMENT_PICTURE_WORDS`, `AnnouncementPicture`; `ANNOUNCEMENT_LIMITS.heading = 160`; `announcementMarkProblems(draft): ('mark_outside_text' | 'unknown_mark' | 'broken_piece')[]`; `OpsAnnouncementDraft` and `OpsAnnouncement` with `template`, `picture`, `heading: string | null`; `NotificationPrefs.updateEmails?`.

- [ ] Tests first: a draft without the new fields parses as `plain`/`none`/`null`; `plain` with a heading or picture is refused; greeting without a heading is refused; `update` takes any audience, `service` only `everyone`; `{name}` in the subject gives `mark_outside_text`; `{nmae}` and `{Name}` give `unknown_mark`; `[card] one`, `[number] 1`, `[picture] cat`, `[crad] a | b`, four `[number]` lines in a row give `broken_piece`; the same lines in a plain draft give nothing.
- [ ] Run `pnpm --filter @tipme/contracts build && node --test packages/contracts/test/announcements.test.mjs`, see them fail, implement, see them pass, commit.

### Task 2: The email

**Files:** `packages/mail/src/templates/{define,layout,layout-poster,registry}.ts`, `types/announcement.ts`, new `types/announcement-marks.ts`, `src/index.ts`; `apps/web/public/email/{heart-present.jpg,home-present.png}`; new `packages/mail/test/announcement-greeting.test.mjs`; `classic-hashes.json` (add the two `member_update#sample` keys only).

**Produces:** `announcementSchema` with optional `template`, `picture`, `heading`, `name`, `number`; `MAIL_TYPES.member_update`; preference `'updates'`; `Letter.look?: 'poster'` and `Letter.picture?`; blocks `heading`, `card`, `picture`; `greetingBlocks(text, person): Block[]`.

- [ ] Tests first: the Christmas text gives the approved order of blocks; html has both pictures with their alt words and the text part has every word; the poster look whatever `ctx.poster` says; name present, missing, starting a line, bold, hostile, ending in a full stop; `{number}` in the card; steps and button for Tips; no unfilled `{`; under 100 KB; plain data renders as today.
- [ ] Implement, run `pnpm --filter @tipme/mail build && pnpm --filter @tipme/mail test`, commit. Render the Christmas email and compare it with the approved picture at 600, 390 and dark.

### Task 3: Database

**Files:** `packages/database/src/schema.ts`, `drizzle/0181_email_maker.sql` (generated), `operations/{announcements,mail-delivery,mail-preferences,profiles}.ts`; tests `tests/integration/announcements.test.mjs`, `packages/database/test/integration/mail-preferences.test.mjs`.

**Produces:** `announcementMailType('update') = 'member_update'`; `announcementMailData(row, person?: { name: string | null; number: number })`; `announcementPerson(db, userId): Promise<{ name: string | null; number: number }>`.

- [ ] Tests first: `update` counts and queues every live confirmed account with no preferences row, News off or guides off, and leaves out unconfirmed, deleted and `updates = false`; each email carries its own name and number, and a deletion between two batches moves nobody; mailGate skips after an unsubscribe; unsubscribing changes `updates` only; a test to staff carries their own name; the approver reads "For everyone: "; the database refuses a plain draft with a picture.
- [ ] Implement, run the two files, commit. Number: rows in `users` created no later than this one (`created_at`, then `id`), deleted ones included.

### Task 4: API

**Files:** `apps/api/src/ops/announcements.controller.ts`, `docs/api/openapi.json`; tests `tests/integration/{ops-announcements-api,notification-prefs}.test.mjs`.

- [ ] Tests first: a greeting preview shows the staff member's own name and number and is the poster letter with `dashboard_poster` off; `{nmae}` answers 400; `updateEmails` reads true by default, saves, and is left alone by an older client; a login with no page can turn it off.
- [ ] Implement (the preview calls `announcementPerson`), regenerate with `pnpm api:openapi`, check with `--check`, commit.

### Task 5: Website

**Files:** `apps/web/src/lib/{ops-announcement-words,notification-prefs}.ts`, `apps/web/src/app/ops/announcements/*`, `app/email/unsubscribed/use-unsubscribe.ts`, `app/ops/ops.css`; tests `apps/web/test/{notification-prefs,announcement-starters}.test.mjs`, `tests/e2e/ops-announcements.spec.ts`.

**Produces:** `STARTERS: { id: 'christmas-2026' | 'greeting' | 'tips' | 'plain'; label; draft }[]`.

- [ ] Tests first: every starter passes `opsAnnouncementDraftSchema`; the Christmas starter has the approved subject, preview line and heading; Settings lists "Greetings, tips and updates from TipMe" for logins with and without a page; a `member_update` unsubscribe says "greetings, tips and updates".
- [ ] Implement: "Start from" (new announcements only), Template, Heading and Picture fields (not for Plain), the list of marks beside the text box, problems shown while typing, kind hints. The page's opening sentence no longer says every announcement needs News turned on.
- [ ] E2e: pick Christmas, preview, save, ask, approve; the pretend inbox holds the email. Commit.

### Task 6: Words, review, draft PR

- [ ] `docs/runbooks/admin-roles.md`, `DECISION-LOG.md`, `ACTIVE_TASK.md`, `HANDOFF.md`.
- [ ] Typecheck, lint, format, unit suites; the touched integration and e2e files. The full suites run in CI.
- [ ] Fresh reviewer over the whole branch; fix what is real.
- [ ] Draft PR into `dev` with screenshots and a "For users" section.

After merge and release, each needing the owner's yes: the pictures load from usetipme.xyz, Announcements is set up in production, the live fee in Ops is 5%, a test reaches the owner, a second person approves.
