# Ops poster: the rest of "Now" (plan 2026-12-14)

Batch 2 of the admin (`/ops`) in the approved "guards off" poster style, stacked on
`feat/ops-poster-shell` (PR #474, plan `2026-12-14-ops-poster-shell.md`): Approvals, Issues and
Search, from `reference/admin.html` (`SCREENS.approvals`, `SCREENS.issues`, `SCREENS.find`, `oact`,
`OHOLD`, `docRope`, `drawRopes`). Presentation only: every read, permission, refusal and audit
write keeps today's code path. Same switch (`dashboard_poster`); off, each page is exactly today's.

## Tasks

1. **Pure model** in `apps/web/src/lib/ops-poster.ts` (test: `apps/web/test/ops-poster.test.mjs`).
   - `opsPosterRedesigned` also covers `/ops/approvals`, `/ops/issues`, `/ops/search`.
   - Approvals: `approvalsHead(waiting)`, `approvalHistoryRow(row)` (Action, Decision, When).
   - Issues: `issueCounts(open, limit)` (one read per kind, "50+" past a full page),
     `issuesHead(counts)`, `issueKindToggle(current, kind)`, `issuesCardTitle(status, kind)`.
   - Search: `searchRows(result)` (Kind, Match, Detail) and `searchTitle(total, q)`.
   - Ropes: `ropeRow(...)`, the reference's `drawRopes` geometry (rope path, clips, each card's
     drop and lean), still: no swing.
2. **Shared logic lifted out of today's pages, unchanged**: `useApprovals` and `ApproveForm`
   (`components/ops/approval-actions.tsx`), `useIssuesList` (`components/ops/use-issues-list.ts`),
   `IssueDetail` (`components/ops/issue-detail.tsx`; the route page passes `useParams`), and
   `useOpsSearch` (`components/ops/use-ops-search.ts`). Today's pages call them as before.
3. **Shared poster parts** (`components/ops/ops-poster-parts.tsx`): the poster head (`lhd`), the
   `.ot` table card whose rows open a sheet, `Say`, the slam. The Overview uses the same parts.
4. **Approvals** (`poster-approvals.tsx`): "Waiting for a second person: **N**"; requests as paper
   clipped to a rope; "Hold to approve" (0.9 s, or Enter) → confirm sheet with today's code and
   note → APPROVED; "Decline…" → today's Why; "Cancel my request"; History in the `.ot` card, a row
   opens its sheet (summary, why, their words, who and when).
5. **Issues** (`poster-issues.tsx`): "Open right now: **N**", kind stamps that filter, Status
   segment (Open/Resolved/All), tape of the newest open, the `.ot` card; a row opens the issue in a
   sheet (today's evidence and actions); hidden contacts as dots with "Reveal…" asking why in
   place; a resolve slams RESOLVED, a request that waits slams SENT FOR APPROVAL.
6. **Search** (`poster-search.tsx`): the reference's `SCREENS.find` (head "Find anything. /
   Who?", the round input and Search pill), results in one `.ot` card, a row opens its sheet
   (Pages link, the tip's refund for those who may).
7. **E2E** `tests/e2e/ops-poster-now.spec.ts` (@alone, serial): switch off → today's three pages;
   on → each poster, hold/Enter to approve with a code → APPROVED, a history row's sheet, an
   issue's sheet with reveal-with-a-reason, the kind filter, a search result's sheet.
8. Screenshots (temporary `zz-` spec), reference vs ours; existing ops specs re-run.
