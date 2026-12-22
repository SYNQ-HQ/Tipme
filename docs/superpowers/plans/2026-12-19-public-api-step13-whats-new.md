# Public API step 13 (developer What's new) Implementation Plan

**Approval:** owner approved the boards (artifact WuaZC9HXBo6ezBisVDKGG3 v1797708113-e55b) with all defaults on 20 Dec 2026 ("approved with defaults, build").

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A changelog entry can carry a "For developers" note that staff approve in the same flow as user notes. Once approved and live, the note appears on the docs site's What's new page (`docs.usetipme.xyz/whats-new`), and the docs site is rebuilt when the published notes change.

**Approval:** board `#/dev-whats-new` (W1 entry section, W2 docs page) in artifact WuaZC9HXBo6ezBisVDKGG3, version 1797707586-a911, proposed 19 Dec 2026, **not yet approved**. Build only after the owner approves the board and answers (or accepts the defaults of) its 8 questions.

**Architecture:** The developer note is a second text on `changelog_entries` (draft + published copy), filled from a `## For developers` section of the PR body, edited and approved on the existing Ops entry page. The app API serves a small public feed of live, approved developer notes. The docs build runs a prebuild script that turns the feed into `content/docs/whats-new.mdx` (escaped MDX) plus a version file. The "Deploy docs" workflow gains an hourly check that compares the feed's version with the one on the live docs site and runs the existing deploy job only when they differ; the deploy still waits for the owner's production approval. This step does not depend on step 8.

**Tech Stack:** Drizzle/Postgres (one migration), `@tipme/contracts` (zod 4), NestJS (app API), Next.js 16 Ops pages, Fumadocs static export (`apps/docs`), GitHub Actions, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` ("Docs", What's new; build order 13). Changelog design: `docs/superpowers/specs/*changelog*` and the 6 Nov changelog decision (staff approve, one approval, in-app only).

## What the code does today (checked 19 Dec 2026 on `dev`, e8712be91)

- `changelog_entries` (`packages/database/src/schema.ts` ~3827): `user_text` (≤ 280), `audience` (`staff` | `everyone` | `pro` | `early_access`), published copies set on approval (`changelog.publish`, a serious action), `live_at` set by the deploy sync, `withdrawn_at`.
- Drafting: `draftFromPullRequest` and `forUsersSection` in `packages/contracts/src/changelog.ts`, mirrored by `essentialBody` in `scripts/changelog-client.mjs` (tested in `scripts/changelog-client.test.mjs`). Copy checks reject the payment partner's name and regulatory claims.
- State and views: `changelogState` in `packages/contracts/src/changelog.ts` returns `recorded` for an unpublished staff-audience entry; `OPS_CHANGELOG_VIEWS = ['all','drafts','users','staff']`; the view filters live in `packages/database/src/operations/changelog-admin.ts` (cases near lines 234–237). User copy checks: `userTextProblems`.
- Ops web: list `apps/web/src/app/ops/changelog/poster-changelog.tsx`, entry `apps/web/src/app/ops/changelog/[number]/page.tsx` ("Who sees it" radios), parts in `changelog-parts.tsx`; e2e `tests/e2e/ops-changelog.spec.ts`.
- Docs: `apps/docs/content/docs/whats-new.mdx` is hand-written (a "Coming soon" callout plus two 18 Dec entries: Webhooks `data.object`, Balance held). `apps/docs/package.json` has `"build": "next build"`, no prebuild. Tests: `node --test test/*.test.mjs` (`content.test.mjs`, `build-output.test.mjs`, `forbidden.mjs`).
- `.github/workflows/deploy-docs.yml`: `workflow_dispatch` only, refuses refs other than `main`, `environment: production` (owner approval), runs `deploy/scripts/ship-docs.sh`. `scripts/changelog-workflows.test.mjs` asserts workflow shapes.
- Public app-API pattern without a session: `apps/api/src/profiles/plan-fees.controller.ts` (`@Controller('v1/plan-fees')`, `@RateLimit`, `@Header('Cache-Control', 'public, max-age=60')`).
- Latest migration on dev: `0173_tip_link_tags`; step 8 takes 0174, step 10 takes 0175.

## Global Constraints

- Copy the W1 and W2 boards exactly. Where the board is silent, the smallest call, listed in the PR body.
- Developer notes go through the same approval as user notes: nothing reaches the docs without a staff approval and a live deploy.
- Same copy checks as user text: never name the payment partner; no regulatory claims.
- Generated MDX must never execute: every `{`, `}`, `<`, `>` outside inline code is escaped; no raw HTML; links only `https://docs.usetipme.xyz/…` or relative `/…`.
- Migration `0176_changelog_developer_text` with a journal `when` later than 0175's; renumber AND re-timestamp at merge if needed.
- Docs deploy stays behind `environment: production`. No new secrets: the feed is public and the version check needs none.
- Checks once each: touched unit/integration tests, typecheck, lint, `pnpm api:openapi --check`, `pnpm --filter @tipme/docs test`, a docs build with a stubbed feed, the extended ops-changelog e2e.
- Never edit `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md`.

## Decisions this plan makes (board defaults)

1. Developer note limit 1,000 characters; Markdown subset: inline code, links, bold. One note per entry.
2. A staff-audience entry with a developer note is a `draft` (needs approval) rather than `recorded`; it never shows in the app.
3. Ops list: a "For developers" tag on rows with a note; a new view `developers`.
4. Feed: `GET v1/changelog/developers` → `{ entries: [{ number, liveAt, text }], version }`, newest first, at most 100, `Cache-Control: public, max-age=300`; `version` = SHA-256 hex of the JSON of `entries`.
5. Page: grouped by Lagos date, newest first; text before the first `: ` in bold (the area).
6. Rebuild trigger: hourly check plus manual dispatch; the owner approves each deploy (production environment).
7. Empty feed: the page shows the board's empty state ("Nothing new yet").
8. The two hand-written 18 Dec entries move into the changelog as developer notes before the first feed deploy (runbook step).

## Review Focus

1. A note containing `{process.env.X}`, `<script>`, `<Callout>` or `import x from 'y'` renders as plain text in the built page (Task 4: escape test plus a build-output check on the stub).
2. A withdrawn entry, or one approved but not yet live, never appears in the feed (Task 3).
3. Editing a developer note after approval does not change the published copy until it is approved again (Task 2).
4. The feed failing during a deploy fails the build instead of shipping an empty What's new (Task 4: `WHATS_NEW_FEED_URL` set + fetch error → exit 1); a local build without the variable keeps the committed page.
5. The hourly check never deploys from a branch other than `main` and never runs the deploy without the production environment (Task 5 workflow test).

---

### Task 1: Contracts and migration

**Files:**

- Modify: `packages/contracts/src/changelog.ts`, `packages/database/src/schema.ts` (`developerText text null`, `publishedDeveloperText text null`, checks length 1–1000), `scripts/changelog-client.mjs` (`essentialBody` keeps `## For developers`)
- Create: `packages/database/drizzle/0176_changelog_developer_text.sql` + journal entry
- Test: `packages/contracts/test/changelog.test.mjs`, `scripts/changelog-client.test.mjs`, `packages/database/test/integration/migration-0176.test.mjs`

**Interfaces (produced):** `CHANGELOG_DEVELOPER_TEXT_LIMIT = 1000`; `forDevelopersSection(body: string): string | null`; `draftFromPullRequest(...)` result gains `developerText: string | null`; `developerTextProblems(text: string): string[]` (same partner-name and regulatory checks as `userTextProblems`, plus length, plus links not on `docs.usetipme.xyz` or relative); `opsChangelogEditSchema` gains `developerText?: string | null`; `OPS_CHANGELOG_VIEWS` gains `'developers'`; `changelogState` takes `developerText` (decision 2).

- [ ] Failing tests: a PR body with `## For users` and `## For developers` sections yields both texts; a body without the section yields `developerText: null`; 1,001 characters → a problem; a link to another host → a problem; the partner-name check fires (use the existing fixture, never write the name); `essentialBody` keeps the developers section and its test still drops other sections; the migration accepts null and 1–1,000 and rejects `''`.
- [ ] Implement; pass; commit.

### Task 2: Admin flow

**Files:**

- Modify: `packages/database/src/operations/changelog-admin.ts` (`developers` view, edit, approve copies `developer_text` → `published_developer_text`, withdraw unchanged), `apps/api/src/changelog/*` (edit body), `apps/web/src/app/ops/changelog/[number]/page.tsx` + `changelog-parts.tsx` (W1 section: text area, counter, preview, problems), `poster-changelog.tsx` (tag + view)
- Test: `packages/database/test/integration/changelog-admin.test.mjs`, `tests/e2e/ops-changelog.spec.ts`

- [ ] Failing tests: staff-audience entry with a note → state `draft`, without → `recorded`; view `developers` lists only entries with a note; approval copies both texts; editing the note after approval leaves `published_developer_text` unchanged and the entry needs approval again (as for user text); e2e: the W1 section shows the counter "0 / 1000", refuses a partner-name note with the board's message, the list shows the tag and the view.
- [ ] Implement; pass; commit with phone + desktop screenshots for the PR.

### Task 3: Public feed

**Files:**

- Create: `apps/api/src/changelog/developer-feed.controller.ts`, `packages/database/src/operations/changelog-developer-feed.ts`
- Modify: `apps/api/src/changelog/changelog.module.ts`, `packages/contracts/src/changelog.ts` (`developerFeedSchema`), `apps/api/openapi.json` (regenerated)
- Test: `apps/api/test/integration/changelog-developer-feed.test.mjs`

**Interfaces (produced):** `developerFeed(db, { limit: 100 }): Promise<{ number: number; liveAt: string; text: string }[]>`; route `GET v1/changelog/developers`, `@RateLimit('changelog_feed')` (new name added to the union in `apps/api/src/checkout/rate-limit.guard.ts`, same budget as `plan_fees`), no session.

- [ ] Failing tests: only entries with `published_developer_text`, `live_at` set and `withdrawn_at` null; newest `live_at` first; 101 entries → 100; `version` stable for the same rows and changes when a note is withdrawn; header `Cache-Control: public, max-age=300`; works signed out.
- [ ] Implement; `pnpm api:openapi --check`; pass; commit.

### Task 4: Docs prebuild

**Files:**

- Create: `apps/docs/scripts/whats-new.mjs` (CLI), `apps/docs/lib/whats-new-render.mjs` (pure), `apps/docs/test/whats-new.test.mjs`
- Modify: `apps/docs/package.json` (`"prebuild": "node scripts/whats-new.mjs"`), `apps/docs/content/docs/whats-new.mdx` (committed fallback = the board's page with today's two entries), `apps/docs/test/build-output.test.mjs`

**Interfaces (produced):** `renderWhatsNew(entries: { liveAt: string; text: string }[], opts: { apiOpen: boolean }): string` (front matter, intro, groups by Lagos date `19 December 2026`, area in bold, empty state when `[]`); `escapeMdx(text: string): string` (escapes `{ } < >` and a leading `import`/`export` outside backtick spans; keeps inline code, bold and links allowed by Task 1).

CLI: with `WHATS_NEW_FEED_URL` unset → exit 0 and leave the committed page; set → fetch (10 s), validate with the shape from Task 3, write `content/docs/whats-new.mdx` and `public/whats-new-version.txt`; any fetch or shape error → exit 1.

- [ ] Failing tests: grouping and order; bold area; `{process.env.X}`, `<script>`, `<Callout>` and `import x from 'y'` come out escaped while `` `data.object` `` stays code; empty → "Nothing new yet"; CLI with a local HTTP stub writes both files; stub returning 500 → exit 1; unset variable → files untouched; build-output test finds no `<script>` from note text in the built page.
- [ ] Implement; pass; commit.

### Task 5: Rebuild trigger

**Files:**

- Modify: `.github/workflows/deploy-docs.yml`, `deploy/scripts/ship-docs.sh` (pass `WHATS_NEW_FEED_URL=https://api.usetipme.xyz/v1/changelog/developers` to the build), `scripts/changelog-workflows.test.mjs`
- Create: `docs/runbooks/docs-whats-new.md`

Workflow: add `schedule: - cron: '17 * * * *'`. New job `check` (no environment, no secrets, `contents: read`): fetch the feed's `version` and `https://docs.usetipme.xyz/whats-new-version.txt`; output `changed=true|false` (a fetch failure of the live file counts as changed; of the feed, the job fails). The `deploy` job `needs: check`, runs `if: github.event_name == 'workflow_dispatch' || needs.check.outputs.changed == 'true'`, keeps `environment: production` and the `main`-only guard (scheduled runs use the default branch, `main`).

- [ ] Failing workflow test: the schedule exists; `check` has no `environment` and no `secrets.` reference; `deploy` keeps `environment: production`, the main-only guard and `needs: check`.
- [ ] Implement; pass. Runbook: the owner approves each pending docs deploy; how to move the two 18 Dec entries into the changelog (create entry, add note, approve) before the first feed deploy; how to retry. Commit.
