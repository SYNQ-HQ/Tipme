'use client';
import Link from 'next/link';
import { useState, type CSSProperties } from 'react';
import type { OpsPerson } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { AvatarImage } from '@/components/avatar';
import { Banner } from '@/components/dashboard-poster';
import { Money } from '@/components/money';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import { FreezeWithdrawals } from '@/components/ops/freeze-withdrawals';
import { PosterHidden } from '@/components/ops/poster-hidden';
import { useLivePages } from '@/components/ops/use-live-pages';
import {
  revealPersonEmail,
  usePeopleList,
  useView,
} from '@/components/ops/use-people-list';
import { can, useOpsAccess } from '@/lib/ops-client';
import {
  activeWords,
  formatCount,
  joinedWords,
  PAGE_STATUS_WORDS,
  pageAfterPerPage,
  PAYOUTS_WORDS,
  PLAN_WORDS,
  showingWords,
  SORT_WORDS,
  type PeoplePageStatus,
  type PeoplePayouts,
  type PeoplePlan,
  type PeopleSort,
  type PerPage,
} from '@/lib/ops-people-view';
import { listCount, opsTagClass, peopleSay } from '@/lib/ops-poster';

// The admin People in the poster style (plan 2026-12-14-ops-poster-people; reference/admin.html
// SCREENS.people and operson). Presentation only: the permission, the address-held filters, the
// read and its audit record, and the email reveal with a reason are today's (use-people-list.ts).

const nameOf = (person: OpsPerson) => person.displayName ?? 'No name yet';
const initialOf = (person: OpsPerson) =>
  Array.from(person.displayName ?? '?')[0]?.toUpperCase() ?? '?';
const pageHref = (handle: string) =>
  `/ops/pages?handle=${encodeURIComponent(handle)}`;
/** You collect (Task 15, spec §9): who collects this page's tips, read-only (today's words). */
const COLLECTION_WORDS = {
  collect: 'You collect',
  direct: 'Account collects',
} as const;
/** The grid's papers lean as the reference's do. */
const LEANS = [-2, 1.5, -1, 2];

function Tag({ word }: { word: string }) {
  return <span className={opsTagClass(word)}>{word}</span>;
}

function Avatar({ person }: { person: OpsPerson }) {
  return (
    <span className="dp-av" aria-hidden="true">
      {person.avatarPath ? (
        <AvatarImage
          src={person.avatarPath}
          name={nameOf(person)}
          width={40}
          height={40}
          sizes="40px"
        />
      ) : (
        initialOf(person)
      )}
    </span>
  );
}

function Select<T extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: T | null;
  choices: [T | null, string][];
  onChange: (value: T | null) => void;
}) {
  return (
    <select
      className="ops-inp"
      aria-label={label}
      value={value ?? ''}
      onChange={(event) => {
        const found = choices.find(
          ([v]) => String(v ?? '') === event.target.value,
        );
        onChange(found ? found[0] : null);
      }}
    >
      {choices.map(([v, words]) => (
        <option key={String(v ?? '')} value={String(v ?? '')}>
          {words}
        </option>
      ))}
    </select>
  );
}

export function PosterPeople() {
  const access = useOpsAccess();
  const {
    allowed,
    money,
    state,
    text,
    type,
    submitSearch,
    change,
    clearAll,
    filtered,
    shown,
    loading,
    failed,
    retry,
    reveal,
    hrefOf,
    go,
  } = usePeopleList();
  const [view, setView] = useView();
  const live = useLivePages(allowed && can(access, 'analytics.view'));
  const [opened, setOpened] = useState<OpsPerson | null>(null);
  const total = shown ? shown.total : null;
  const hi = filtered ? 'Accounts that match:' : 'Every account on TipMe:';

  return (
    <div className="dp ops-now ops-people-poster">
      <PosterHead
        title="People"
        chip="People"
        hi={hi}
        big={<GiantCount value={listCount(total)} label={hi} />}
        say={peopleSay(live)}
        sticker={{ kind: 'heart', tilt: 12 }}
      />
      {!allowed ? (
        <div className="ops-banners">
          <Banner icon="lock" title="Not part of your role">
            Seeing everyone needs the “search.view” permission.
          </Banner>
        </div>
      ) : (
        <>
          <p className="dp-sr" aria-live="polite">
            {shown
              ? `${formatCount(shown.total)} ${filtered ? (shown.total === 1 ? 'account matches' : 'accounts match') : shown.total === 1 ? 'account' : 'accounts'}`
              : ''}
          </p>
          <div className="ops-fil dp-rv">
            <form
              role="search"
              aria-label="Find people"
              onSubmit={submitSearch}
            >
              <input
                className="ops-inp"
                type="search"
                aria-label="Search people"
                autoComplete="off"
                spellCheck={false}
                maxLength={100}
                placeholder={
                  money ? 'Name, @username or email' : 'Name or @username'
                }
                value={text}
                onChange={(event) => type(event.target.value)}
              />
            </form>
            <Select<PeoplePlan>
              label="Plan"
              value={state.plan}
              choices={[
                [null, 'All plans'],
                ['free', PLAN_WORDS.free],
                ['pro', PLAN_WORDS.pro],
              ]}
              onChange={(plan) => change({ plan })}
            />
            <Select<PeoplePageStatus>
              label="Page"
              value={state.pageStatus}
              choices={[
                [null, 'Any page'],
                ...(['live', 'offline', 'suspended', 'none'] as const).map(
                  (status): [PeoplePageStatus, string] => [
                    status,
                    PAGE_STATUS_WORDS[status],
                  ],
                ),
              ]}
              onChange={(pageStatus) => change({ pageStatus })}
            />
            <Select<PeoplePayouts>
              label="Payouts"
              value={state.payouts}
              choices={[
                [null, 'All payouts'],
                ['set_up', PAYOUTS_WORDS.set_up],
                ['not_set_up', PAYOUTS_WORDS.not_set_up],
              ]}
              onChange={(payouts) => change({ payouts })}
            />
            <input
              className="ops-inp"
              type="date"
              aria-label="Joined from"
              value={state.joinedFrom}
              onChange={(event) => change({ joinedFrom: event.target.value })}
            />
            <input
              className="ops-inp"
              type="date"
              aria-label="Joined to"
              value={state.joinedTo}
              onChange={(event) => change({ joinedTo: event.target.value })}
            />
            <Select<PeopleSort>
              label="Sort"
              value={state.sort}
              choices={(
                [
                  'newest',
                  'oldest',
                  'name',
                  ...(money ? ['most_tips' as const] : []),
                ] as const
              ).map((sort): [PeopleSort, string] => [sort, SORT_WORDS[sort]])}
              onChange={(sort) => change({ sort: sort ?? 'newest' })}
            />
            {filtered && (
              <button
                type="button"
                className="dp-pill ops-pill-chip"
                onClick={clearAll}
              >
                Clear filters
              </button>
            )}
            <div className="ops-seg ops-fil-end" role="group" aria-label="View">
              {(['list', 'grid'] as const).map((choice) => (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={view === choice}
                  onClick={() => setView(choice)}
                >
                  {choice === 'list' ? 'List' : 'Grid'}
                </button>
              ))}
            </div>
          </div>
          {failed && (
            <div className="ops-banners">
              <Banner
                icon="info"
                title="We couldn’t load the list"
                action={{ label: 'Try again', onClick: retry }}
              >
                The connection may have dropped. Your filters are kept.
              </Banner>
            </div>
          )}
          <div aria-busy={loading} data-testid="ops-people">
            {!failed && !shown && (
              <p className="ops-mute" role="status">
                Loading accounts
              </p>
            )}
            {!failed && shown && shown.items.length === 0 && (
              <OpsCard
                title={filtered ? 'No accounts match.' : 'No accounts yet.'}
              >
                <p className="ops-mute">
                  {filtered
                    ? 'Try a different spelling, or fewer filters.'
                    : ''}
                </p>
              </OpsCard>
            )}
            {!failed &&
              shown &&
              shown.items.length > 0 &&
              (view === 'grid' ? (
                <ul className="ops-grid ops-pgrid" aria-label="People">
                  {shown.items.map((person, i) => (
                    <li key={person.id} className="dp-rv">
                      <button
                        type="button"
                        className="dp-paper ops-rcard ops-pcard"
                        aria-haspopup="dialog"
                        style={
                          {
                            '--r': `${LEANS[i % LEANS.length]}deg`,
                          } as CSSProperties
                        }
                        onClick={() => setOpened(person)}
                      >
                        <Avatar person={person} />
                        {/* Spans: a button holds phrasing content only, no heading or paragraph. */}
                        <span className="ops-pcard-name">{nameOf(person)}</span>
                        <span className="ops-pcard-handle">
                          {person.handle ? `@${person.handle}` : 'No page yet'}
                        </span>
                        <small>
                          {PLAN_WORDS[person.plan]} ·{' '}
                          {PAGE_STATUS_WORDS[person.pageStatus]}
                        </small>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <OpsCard
                  title={SORT_WORDS[state.sort]}
                  right={
                    <span className="ops-mute">
                      {showingWords(shown.page, shown.perPage, shown.total)}
                    </span>
                  }
                >
                  <OpsTable
                    label="People"
                    head={[
                      'Name',
                      'Username',
                      'Plan',
                      'Page',
                      'Payouts',
                      'Joined',
                    ]}
                    rows={shown.items.map((person) => ({
                      key: person.id,
                      cells: [
                        <span key="n" className="ops-who">
                          <Avatar person={person} />
                          {nameOf(person)}
                          {person.business && <Tag word="Business" />}
                        </span>,
                        person.handle ? `@${person.handle}` : 'No page yet',
                        <Tag key="p" word={PLAN_WORDS[person.plan]} />,
                        <Tag
                          key="s"
                          word={PAGE_STATUS_WORDS[person.pageStatus]}
                        />,
                        <Tag
                          key="o"
                          word={
                            PAYOUTS_WORDS[
                              person.payoutsSetUp ? 'set_up' : 'not_set_up'
                            ]
                          }
                        />,
                        joinedWords(person.joinedAt),
                      ],
                      onOpen: () => setOpened(person),
                    }))}
                  />
                </OpsCard>
              ))}
          </div>
          {shown && shown.total > 0 && !failed && (
            <Pager
              page={shown.page}
              perPage={shown.perPage}
              total={shown.total}
              hrefFor={(page) => hrefOf({ ...state, page })}
              onPerPage={(perPage) =>
                go({
                  ...state,
                  perPage,
                  page: pageAfterPerPage(shown.page, shown.perPage, perPage),
                })
              }
            />
          )}
        </>
      )}
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={opened ? nameOf(opened) : 'Person'}
        testId="person-sheet"
      >
        {opened && (
          <PersonSheet
            person={opened}
            money={money}
            mayFreeze={can(access, 'payouts.resolve')}
            mayEndSessions={can(access, 'recoveries.manage')}
            now={reveal.now}
            revealed={reveal.revealed[opened.id]}
            onRevealed={(email) => reveal.finish(opened.id, email)}
          />
        )}
      </PosterSheet>
    </div>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="ops-dps-row">
      <div className="ops-dps-txt">
        <b>{label}</b>
        <small>{children}</small>
      </div>
    </div>
  );
}

/** One person (reference operson): today's facts for them, the email hidden until a reason. */
function PersonSheet({
  person,
  money,
  mayFreeze,
  mayEndSessions,
  now,
  revealed,
  onRevealed,
}: {
  person: OpsPerson;
  money: boolean;
  mayFreeze: boolean;
  mayEndSessions: boolean;
  now: number;
  revealed: string | null | undefined;
  onRevealed: (email: string | null) => void;
}) {
  return (
    <div className="ops-dps-page ops-person">
      <p>
        <Tag word={PLAN_WORDS[person.plan]} />{' '}
        <Tag word={PAGE_STATUS_WORDS[person.pageStatus]} />{' '}
        <Tag
          word={PAYOUTS_WORDS[person.payoutsSetUp ? 'set_up' : 'not_set_up']}
        />
        {person.business && (
          <>
            {' '}
            <Tag word="Business" />
          </>
        )}
      </p>
      <Row label="Username">
        {person.handle ? `@${person.handle}` : 'No page yet'}
      </Row>
      {person.email ? (
        <PosterHidden
          label="Email"
          masked={person.email}
          canReveal={money}
          revealed={
            revealed === undefined ? undefined : (revealed ?? 'No email')
          }
          onReveal={async (reason) => {
            const answer = await revealPersonEmail(person.id, reason);
            if ('refused' in answer) return answer.refused;
            onRevealed(answer.email);
            return null;
          }}
        />
      ) : (
        <Row label="Email">No email</Row>
      )}
      <Row label="Joined">{joinedWords(person.joinedAt)}</Row>
      <Row label="Last active">{activeWords(person.lastActiveAt, now)}</Row>
      <Row label="Collection">
        {person.collectionMode ? COLLECTION_WORDS[person.collectionMode] : '—'}
      </Row>
      {money && (
        <div className="ops-dps-row">
          <div className="ops-dps-txt">
            <b>Tips received</b>
          </div>
          <b className="dp-num">
            <Money minor={person.tipsTotalMinor ?? '0'} />
          </b>
        </div>
      )}
      {person.handle && (
        <p>
          <Link
            className="dp-pill ops-pill-chip ops-pill-sm"
            href={pageHref(person.handle)}
          >
            Open their page
          </Link>
        </p>
      )}
      {/* Someone with a page is frozen from it (Pages). */}
      {!person.handle && mayFreeze && (
        <FreezeWithdrawals
          path={`/v1/ops/users/${person.id}/withdrawal-freeze`}
          userId={person.id}
          mayEndSessions={mayEndSessions}
        />
      )}
    </div>
  );
}

function Pager({
  page,
  perPage,
  total,
  hrefFor,
  onPerPage,
}: {
  page: number;
  perPage: PerPage;
  total: number;
  hrefFor: (page: number) => string;
  onPerPage: (perPage: PerPage) => void;
}) {
  const last = Math.max(1, Math.ceil(total / perPage));
  const step = (to: number, words: string, rel: 'prev' | 'next') =>
    to < 1 || to > last ? (
      <span className="dp-pill ops-pill-chip" aria-disabled="true">
        {words}
      </span>
    ) : (
      <Link
        className="dp-pill ops-pill-chip"
        href={hrefFor(to)}
        rel={rel}
        scroll={false}
      >
        {words}
      </Link>
    );
  return (
    <nav className="ops-pager" aria-label="Pages">
      <p>{showingWords(page, perPage, total)}</p>
      <select
        className="ops-inp"
        aria-label="Per page"
        value={perPage}
        onChange={(event) => onPerPage(Number(event.target.value) as PerPage)}
      >
        {[25, 50, 100].map((n) => (
          <option key={n} value={n}>
            {n} a page
          </option>
        ))}
      </select>
      {step(page - 1, '‹ Previous', 'prev')}
      <span>
        Page {formatCount(page)} of {formatCount(last)}
      </span>
      {step(page + 1, 'Next ›', 'next')}
    </nav>
  );
}
