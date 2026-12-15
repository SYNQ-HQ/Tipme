# Ops poster: Record group (plan 2026-12-14)

Batch 6 of the admin (`/ops`) in the approved "guards off" poster style, stacked on
`feat/ops-poster-platform` (plan `2026-12-14-ops-poster-platform.md`). Audit log, Changelog and
Announcements, from `reference/admin.html` (`SCREENS.audit`, `OT.changelog`, `OT.announcements`,
`OS.audit`, `OSC`). Presentation only: every read, permission, fresh code, required reason, second
person, request body, refusal and audit write keeps today's code path. Same switch
(`dashboard_poster`); off, each page is exactly today's.

`/ops/changelog/[number]` is not drawn in the reference: it keeps today's content (edit, Approve,
Ask for approval, Withdraw) on the shell's card. The changelog poster's row sheet links to it.

Where the reference has something today's page lacks, it is left out and asked about, never
invented: the audit filter row (no server filter exists), the audit Role column (the entry has no
role), the changelog Search and Add (entries come from merged PRs), and the changelog's user text in
the list (the list read has the audience only).

## Tasks

1. **Pure model** in `apps/web/src/lib/ops-poster.ts` (test: `apps/web/test/ops-poster.test.mjs`).
   - `opsPosterRedesigned` also covers `/ops/audit`, `/ops/changelog`, `/ops/announcements` (not
     an entry's page).
   - `auditRow(entry)`: Who and What in today's words (`Staff …a1b2c3` / System, `user …a1b2c3`).
   - `auditTape(rows)`: each entry as its action (bold) and subject kind, never an id.
   - `changelogRow(row)`: Change (the staff text's first line), For users (who sees it, or —),
     State (today's stamp, Live as the reference's Published tone), Merged.
   - `draftsCount(list)`: the head's count from today's Drafts read ("50+" past a page).
   - Announcements' words move, unchanged, to `lib/ops-announcement-words.ts` (`stateWords`,
     `peopleCount`, `KINDS`, `draftOf`, `sameDraft`, `darkened`), read by today's page and the poster.
   - `announcementRow(row, paused)`: Subject, To, State (today's words) and its tone, When (sending
     started, or —).
   - `announcementsBig(rows)`: who the newest announcement goes to (counted now for a draft,
     at approval once sending started), "—" with none.
   - `announcementAskStale(held, failed, rows)`: a confirm closes when a re-read changed its
     announcement (state or revision) or failed.
2. **Shared logic lifted out of today's pages, unchanged**:
   - Audit (`app/ops/audit/audit-parts.tsx`): `useAuditLog` (the read, fresh code, Show older),
     `AuditAction`, `AuditReason`.
   - Changelog (`app/ops/changelog/changelog-parts.tsx`): `useChangelogList` (permission, view,
     read, Show older) and the empty words.
   - Announcements (`app/ops/announcements/announcement-parts.tsx`): `useAnnouncements` (the read,
     live signal and 5 s fallback, save, preview, test, ask, cancel), `DailyLimitNotice`, `Preview`,
     `AnnouncementForm`.
3. **Audit log** (`poster-audit.tsx`, base scene): "Who did what, when and why." / **Kept.** /
   "Entries cannot be changed or removed. Not by owners either." (true: `audit_events` triggers
   refuse UPDATE and DELETE, ADR-0010), tape, `.ot` "Newest first" (Did, What, Who, When, Why); a
   row opens its sheet; Show older entries. A failed read shows only today's notice.
4. **Changelog** (`poster-changelog.tsx`, lilac): "Drafts waiting to be published: **N**", tape,
   today's four views as the segment, `.ot` (Change, For users, State, Merged); a row opens its
   sheet (state, notes, merged, staff text, who sees it, Open the entry). Today's role refusal.
5. **Announcements** (`poster-announcements.tsx`, purple): "One email to **N**", today's daily
   limit words and not-set-up warning, tape, "Add…" (a new announcement in a sheet), `.ot`
   (Subject, To, State, When); a row opens it in a sheet (today's form, preview and test). "Hold to
   ask to send" (0.9 s, or Enter) → Are you sure? with today's Why → today's request (fresh code
   when asked) → SENT FOR APPROVAL, or SENDING when it ran alone; "Hold to stop sending" / "Hold to
   cancel" → Why → STOPPED / CANCELLED.
6. **E2E** `tests/e2e/ops-poster-record.spec.ts` (@alone, serial): switch off → today's three; on →
   each head, an audit row's sheet and Show older, changelog views and a row's sheet to the entry
   on the card, an announcement added, held to ask (answer held with `page.route`: nothing is
   sent) → SENT FOR APPROVAL, Enter, cancelled → CANCELLED; a role without these permissions sees
   no change actions. `ops-poster.spec.ts`'s "page not yet drawn" moves to Giving and Staff.
7. Screenshots (temporary `zz-` spec), reference vs ours; existing specs for these pages re-run.
