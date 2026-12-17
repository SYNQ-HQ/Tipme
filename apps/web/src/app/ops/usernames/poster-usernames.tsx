'use client';
import { useEffect, useId, useRef, useState } from 'react';
import {
  TAKE_BACK_CATEGORY_WORDS,
  type OpsReservation,
} from '@tipme/contracts';
import Link from 'next/link';
import { Button, InputField, Slip } from '@tipme/ui';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Banner, Tape } from '@/components/dashboard-poster';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { ReasonAction } from '@/components/ops/reason-action';
import {
  CheckAnswer,
  Facts,
  useUsernames,
} from '@/components/ops/username-check';
import { listCount, reservedRow } from '@/lib/ops-poster';
import { takeBackStateWords } from '@/lib/take-back-words';

// The admin Usernames in the poster style (plan 2026-12-14-ops-poster-people; reference/admin.html
// OT.usernames, OGATED). Presentation only: the list, the check, reserve, release, take-back and
// the handover (claim link and give to account), each with today's fresh-code prompt, refusals and
// words, are today's (username-check.tsx).

const HI = 'Reserved names:';

export function PosterUsernames() {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const {
    allowed,
    name,
    setName,
    answer,
    checking,
    checkFailed,
    list,
    listFailed,
    filters,
    setFilters,
    said,
    saidAt,
    submitCheck,
    refused,
    onReserve,
    onRelease,
    onTakeBack,
    onCancelTakeBack,
    onGiven,
    applyFilters,
    recheck,
  } = useUsernames();
  const [checkOpen, setCheckOpen] = useState(false);
  const [opened, setOpened] = useState<OpsReservation | null>(null);
  // After a release from the reserved sheet: the sheet's own effect has closed the dialog (a
  // child's effects run first), so the outcome on the page can take focus.
  const focusAfterClose = useRef(false);
  useEffect(() => {
    if (opened !== null || !focusAfterClose.current) return;
    focusAfterClose.current = false;
    saidAt.current?.focus();
  }, [opened, saidAt]);
  // A change that waits for a second person slams, as the reference's oqueue does.
  useEffect(() => {
    if (said?.title.startsWith('Waiting')) fire('SENT FOR APPROVAL');
    // Only when a new answer is said.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [said]);
  const reservations = list?.reservations ?? [];

  return (
    <div ref={root} className="dp ops-now ops-usernames-poster">
      <PosterHead
        title="Usernames"
        chip="Usernames · needs a fresh code"
        hi={HI}
        big={
          <GiantCount
            value={listCount(list ? reservations.length : null, list?.more)}
            label={HI}
          />
        }
        say={{
          text: 'A reserved name can’t be claimed at sign-up or taken by a username change.',
          highlight: 'taken by a username change',
        }}
        sticker={{ kind: 'heart', tilt: 12 }}
      />
      {stamp}
      {!allowed ? (
        <div className="ops-banners">
          <Banner icon="lock" title="Not part of your role">
            Reserving usernames needs the usernames.manage permission.
          </Banner>
        </div>
      ) : (
        <>
          <Tape
            items={reservations.map((row) => ({
              id: row.id,
              content: `@${row.name}`,
            }))}
            tone="black"
            angle={-2.2}
          />
          {/* While the check sheet is open the outcome is said, and focused, inside it instead:
              this one sits behind the modal. */}
          <div
            ref={checkOpen ? undefined : saidAt}
            tabIndex={-1}
            className="ops-banners ops-said"
          >
            {said && (
              <Banner
                icon={said.tone === 'error' ? 'info' : 'shield'}
                title={said.title}
              >
                {said.text}
              </Banner>
            )}
          </div>
          <form
            className="ops-fil dp-rv"
            aria-label="Filter reserved usernames"
            onSubmit={applyFilters}
          >
            <input
              className="ops-inp"
              type="search"
              placeholder="Search"
              aria-label="Starts with"
              autoComplete="off"
              spellCheck={false}
              maxLength={30}
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
            />
            <select
              className="ops-inp"
              aria-label="Source"
              value={filters.state}
              onChange={(e) =>
                setFilters({ ...filters, state: e.target.value })
              }
            >
              <option value="">All</option>
              <option value="staff">Staff</option>
              <option value="take_back">Take-back</option>
            </select>
            <button type="submit" className="dp-pill ops-pill-chip ops-pill-sm">
              Show
            </button>
            <button
              type="button"
              className="dp-pill ops-pill-chip ops-pill-sm"
              aria-haspopup="dialog"
              onClick={() => setCheckOpen(true)}
            >
              Check a name…
            </button>
          </form>
          <p className="ops-holdtip">
            A reserved username can’t be claimed at sign-up or taken by a
            username change. The public sees “reserved”, exactly as for TipMe’s
            own words. Reserving and releasing happen at once, with your reason
            in the audit log. A reserved username can be handed to one account,
            by a claim link you send them or by giving it to their account.
            Taking a username back from a page waits for a second person when
            one is available.
          </p>
          {listFailed && (
            <div className="ops-banners">
              <Banner icon="info" title="Couldn’t load the reserved usernames">
                {listFailed}
              </Banner>
            </div>
          )}
          {!list && !listFailed && (
            <p className="ops-mute" role="status">
              Loading reserved usernames
            </p>
          )}
          {list && (
            <OpsCard
              title="Reserved"
              right={
                list.more ? (
                  <span className="ops-mute">
                    Showing the newest {reservations.length}
                  </span>
                ) : undefined
              }
            >
              {reservations.length === 0 ? (
                <p className="ops-mute">
                  No staff reservation matches. TipMe’s own list is below.
                </p>
              ) : (
                <OpsTable
                  label="Reserved usernames, newest first"
                  head={['Name', 'Why', 'Added by', 'When']}
                  rows={reservations.map((row) => {
                    const cells = reservedRow(row);
                    return {
                      key: row.id,
                      cells: [
                        cells.name,
                        <span key="w" className="ops-wrap">
                          {cells.why}
                        </span>,
                        cells.by,
                        cells.when,
                      ],
                      onOpen: () => setOpened(row),
                      openLabel: `${cells.name}. Open`,
                    };
                  })}
                />
              )}
              {list.more && (
                <p className="ops-mute">
                  Search by the start of the name to find others, or check a
                  name.
                </p>
              )}
            </OpsCard>
          )}
          {list && (
            <OpsCard title="Take-backs">
              {list.pending && list.pending.length > 0 && (
                <ul className="ops-list">
                  {list.pending.map((request) => (
                    <li key={request.requestId}>
                      @{request.name}: Waiting for approval.{' '}
                      <Link href="/ops/approvals">Open Approvals</Link>
                    </li>
                  ))}
                </ul>
              )}
              {(list.takeBacks ?? []).length === 0 && !list.pending?.length && (
                <p className="ops-mute">
                  No take-backs. Check a name to take it back from a page.
                </p>
              )}
              {(list.takeBacks ?? []).length > 0 && (
                <OpsTable
                  label="Take-backs, open ones first"
                  head={[
                    'Name',
                    'Page',
                    'Category',
                    'State',
                    'Asked by',
                    'New username',
                  ]}
                  rows={(list.takeBacks ?? []).map((row) => ({
                    key: row.id,
                    cells: [
                      `@${row.name}`,
                      `@${row.pageHandle}`,
                      TAKE_BACK_CATEGORY_WORDS[row.category],
                      takeBackStateWords(row),
                      row.requestedBy,
                      row.newHandle ? `@${row.newHandle}` : '—',
                    ],
                  }))}
                />
              )}
            </OpsCard>
          )}
          {list && (
            <OpsCard
              title="TipMe’s own list"
              right={<span className="ops-mute">{list.builtIn.length}</span>}
            >
              <p className="ops-mute">
                Built into TipMe: its own pages and words it may need. They
                can’t be released here.
              </p>
              <p>{list.builtIn.join(', ')}</p>
            </OpsCard>
          )}
        </>
      )}
      <PosterSheet
        open={checkOpen}
        onClose={() => setCheckOpen(false)}
        title="Check a name"
        testId="username-check-sheet"
      >
        {checkOpen && (
          <div className="ops-dps-page ops-username-check">
            <form
              className="settings-form"
              aria-label="Check a name"
              onSubmit={(e) => void submitCheck(e)}
            >
              <InputField
                id={`${id}-name`}
                label="Name"
                hint="Case and - or _ don’t matter: MTN, mtn and Mtn are one name."
                autoComplete="off"
                spellCheck={false}
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Button
                variant="continue"
                type="submit"
                disabled={checking}
                aria-busy={checking}
              >
                Check
              </Button>
            </form>
            {checkFailed && (
              <Slip dense tone="error" title="Couldn’t check that name">
                {checkFailed}
              </Slip>
            )}
            <div ref={saidAt} tabIndex={-1} className="ops-said">
              {said && (
                <Banner
                  icon={said.tone === 'error' ? 'info' : 'shield'}
                  title={said.title}
                >
                  {said.text}
                </Banner>
              )}
            </div>
            {answer && (
              <CheckAnswer
                key={`${answer.name}-${answer.state}`}
                answer={answer}
                onReserve={(reason) => onReserve(answer.name, reason)}
                onRelease={(reason) => onRelease(answer.name, reason)}
                onTakeBack={(outcome) => onTakeBack(answer.name, outcome)}
                onCancelTakeBack={(takeBackId, reason) =>
                  onCancelTakeBack(answer.name, takeBackId, reason)
                }
                onHandoverChanged={() => void recheck(answer.name)}
                onHandoverRefused={(result) => refused(answer.name, result)}
                onGiven={onGiven}
              />
            )}
          </div>
        )}
      </PosterSheet>
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={opened ? `@${opened.name}` : 'Reserved name'}
        testId="reserved-sheet"
      >
        {opened && (
          <div className="ops-dps-page">
            <Facts reservation={opened} />
            <ReasonAction
              open={`Release @${opened.name}…`}
              field={`Why release @${opened.name}?`}
              submit="Release this username"
              onSubmit={async (reason) => {
                const problem = await onRelease(opened.name, reason);
                if (!problem) {
                  // Close the sheet first, then focus the outcome on the page (below).
                  focusAfterClose.current = true;
                  setOpened(null);
                }
                return problem;
              }}
            />
          </div>
        )}
      </PosterSheet>
    </div>
  );
}
