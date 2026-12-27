'use client';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import type {
  GiftRow,
  GiftStatus,
  GivingBranchRow,
  GivingCategoryRow,
  GivingOrganisationDetail,
  GivingPage,
} from '@tipme/contracts';
import { GIFT_STATUSES } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce, givingMay } from '@tipme/domain';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { usePanel } from '@/components/dashboard/use-panel';
import { useOnline } from '@/components/use-online';
import { giftsCsvPath, giftsPath } from '@/lib/giving/dashboard-api';
import { lagosToday } from '@/lib/giving/dashboard-period';
import {
  listGivingBranches,
  listGivingCategories,
} from '@/lib/giving/setup-api';
import { timeOf } from '@/lib/lagos-time';
import {
  STATUS_WORDS,
  filterChips,
  giftTag,
  groupGifts,
  type GiftFilters,
} from '@/lib/redesign-giving-gifts';
import { apiDownload, apiFetch } from '@/lib/session-client';
import { Heart } from './heart';
import { Bone, LoadFailedCard, Money, Tag } from './parts';
import { Field, Main, SetSheet } from './settings-parts';
import { useLagosToday } from './use-lagos-today';

const T = GIVING_COPY.dashboard.transactions;
const EMPTY: GiftFilters = {
  q: '',
  categoryId: '',
  branchId: '',
  status: '',
  from: '',
  to: '',
};
/** Typing stops this long before the search is asked. */
const PAUSE_MS = 300;

type OpenGift = (giftId: string, from: HTMLElement) => void;

/** One gift in a list: what it was for, who gave it, where and when, and how much. */
export function GiftButton({
  gift,
  when,
  branches,
  onOpen,
  className = '',
}: {
  gift: GiftRow;
  when: string;
  /** Whether to say which branch: not to someone who only has one. */
  branches: boolean;
  onOpen: OpenGift;
  className?: string;
}) {
  const tag = giftTag(gift.status);
  return (
    <button
      type="button"
      className={`dr-row dr-gift ${className}`}
      data-gift={gift.id}
      onClick={(event) => onOpen(gift.id, event.currentTarget)}
    >
      <span className="dr-row__words">
        <b>{gift.category}</b>
        <small>
          {[gift.giver, branches && gift.branch, when]
            .filter(Boolean)
            .join(', ')}
        </small>
        {tag && <Tag tone={tag.tone}>{tag.text}</Tag>}
      </span>
      <strong className={tag ? 'dr-gift__not' : undefined}>
        <Money minor={gift.amountMinor} />
      </strong>
    </button>
  );
}

/** Whether this person sees more than one branch's gifts. */
export const seesBranches = (organisation: GivingOrganisationDetail) =>
  branchesInForce(organisation) && organisation.role !== 'branch_admin';

/**
 * The redesigned Gifts (batch 9, approved 27 Dec 2026): every gift under its day, searched by
 * reference, filtered and downloaded. The reads, the filters and who may download are today's.
 */
export function GivingGifts({
  organisation,
  onOpen,
  onShare,
}: {
  organisation: GivingOrganisationDetail;
  onOpen: OpenGift;
  /** Not before TipMe verifies it: there is no page to share yet. */
  onShare?: () => void;
}) {
  const online = useOnline();
  const branches = seesBranches(organisation);
  const lists = useLists(organisation.id, branches);
  const [filters, setFilters] = useState<GiftFilters>(EMPTY);
  const [typed, setTyped] = useState('');
  const [filtering, setFiltering] = useState(false);
  const [file, setFile] = useState('');
  const [said, say] = useState('');
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const timer = window.setTimeout(
      () =>
        setFilters((last) =>
          last.q === typed.trim() ? last : { ...last, q: typed.trim() },
        ),
      PAUSE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [typed]);
  // What was pressed goes away with the filter: the search box is where the rest starts from.
  const change = (next: GiftFilters) => {
    setFilters(next);
    search.current?.focus();
  };
  const downloading = useRef(false);
  const download = async () => {
    if (downloading.current) return;
    downloading.current = true;
    setFile(T.preparing);
    const { ok } = await apiDownload(
      giftsCsvPath(organisation.id, filters),
      `tipme-giving-${lagosToday()}.csv`,
    );
    downloading.current = false;
    setFile(ok ? T.downloaded : T.downloadFailed);
  };
  const chips = filterChips(filters, lists);
  const path = giftsPath(organisation.id, filters);
  return (
    <div className="dr-gifts">
      <div className="dr-gifts__tools">
        <label className="dr-search">
          <svg
            className="dps-i"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M11 18A7 7 0 1 0 11 4A7 7 0 0 0 11 18ZM16 16L21 21" />
          </svg>
          <input
            ref={search}
            type="search"
            aria-label="Search by reference"
            placeholder="Reference, like 7K2M"
            autoComplete="off"
            maxLength={20}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="dr-btn dr-btn--ground"
          onClick={() => setFiltering(true)}
        >
          Filter
        </button>
        {givingMay(organisation.role, 'export') && (
          <button
            type="button"
            className="dr-btn dr-btn--ground"
            disabled={!online}
            onClick={() => void download()}
          >
            Download
          </button>
        )}
      </div>
      <p role="status" className="dr-said-so">
        {file}
      </p>
      <p role="status" className="sr-only">
        {said}
      </p>
      {chips.length > 0 && (
        <div className="dr-gifts__chips" role="group" aria-label="Filters">
          {chips.map(({ key, words }) => (
            <button
              key={key}
              type="button"
              className="dr-btn dr-btn--ground dr-btn--small"
              aria-label={`${words}, remove`}
              onClick={() => change({ ...filters, [key]: '' })}
            >
              {words}
              <NavIcon name="x" />
            </button>
          ))}
        </div>
      )}
      <List
        // Its own reads for its own filters: never the last ones' gifts under these.
        key={path}
        path={path}
        more={(cursor) => giftsPath(organisation.id, { ...filters, cursor })}
        filtered={Object.values(filters).some(Boolean)}
        branches={branches}
        online={online}
        onOpen={onOpen}
        onShare={onShare}
        onClear={() => {
          setTyped('');
          change(EMPTY);
        }}
        say={say}
      />
      {filtering && (
        <Filters
          lists={lists}
          branches={branches}
          filters={filters}
          onClose={() => setFiltering(false)}
          onShow={(chosen) => {
            setFiltering(false);
            setFilters({ ...chosen, q: typed.trim() });
          }}
        />
      )}
    </div>
  );
}

/** What there is to filter by. A list that doesn't load only leaves its choice out. */
function useLists(id: string, branches: boolean) {
  const [categories, setCategories] = useState<GivingCategoryRow[]>([]);
  const [places, setPlaces] = useState<GivingBranchRow[]>([]);
  useEffect(() => {
    void listGivingCategories(id).then(
      (found) => found.ok && setCategories(found.data),
    );
    if (branches)
      void listGivingBranches(id).then(
        (found) => found.ok && setPlaces(found.data),
      );
  }, [id, branches]);
  return { categories, branches: places };
}

function List({
  path,
  more: pathAfter,
  filtered,
  branches,
  online,
  onOpen,
  onShare,
  onClear,
  say,
}: {
  path: string;
  more: (cursor: string) => string;
  filtered: boolean;
  branches: boolean;
  online: boolean;
  onOpen: OpenGift;
  onShare?: () => void;
  onClear: () => void;
  say: (words: string) => void;
}) {
  const today = useLagosToday();
  const [later, setLater] = useState<{
    rows: GiftRow[];
    next: string | null;
  } | null>(null);
  const { data, error, reload } = usePanel<GivingPage<GiftRow>>(path, {
    // Not once someone has read on: the first page moving would leave a gap before the next.
    resync: later === null,
  });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const list = useRef<HTMLElement>(null);
  /** The first gift of the last page: "Show more" goes, so the keyboard goes on from there. */
  const goOn = useRef<string | null>(null);
  useEffect(() => {
    if (!goOn.current) return;
    list.current
      ?.querySelector<HTMLElement>(`[data-gift="${goOn.current}"]`)
      ?.focus();
    goOn.current = null;
  }, [later]);
  const rows = data && [...data.rows, ...(later?.rows ?? [])];
  const next = later ? later.next : (data?.next ?? null);
  const count = rows?.length;
  useEffect(() => {
    if (count === undefined) return;
    say(
      count === 0
        ? 'No gifts'
        : `${count} ${count === 1 ? 'gift' : 'gifts'}${next ? ', and more' : ''}`,
    );
  }, [count, next, say]);
  const showMore = useCallback(async () => {
    if (!next || busy) return;
    setBusy(true);
    setFailed(false);
    const result = await apiFetch<GivingPage<GiftRow>>(pathAfter(next));
    if (result.ok) {
      if (!result.data.next) goOn.current = result.data.rows[0]?.id ?? null;
      setLater((last) => ({
        rows: [...(last?.rows ?? []), ...result.data.rows],
        next: result.data.next,
      }));
    } else setFailed(true);
    setBusy(false);
  }, [next, busy, pathAfter]);

  if (!rows)
    return error ? (
      <LoadFailedCard onRetry={reload} />
    ) : (
      <section className="dr-card dr-bones" role="status">
        <span className="sr-only">Loading gifts</span>
        <Bone height={24} width="30%" />
        {[1, 2, 3, 4].map((n) => (
          <Bone key={n} height={52} />
        ))}
      </section>
    );
  if (rows.length === 0)
    return filtered ? (
      <section className="dr-card">
        <p className="dr-lead">No gift matches</p>
        <p className="dr-quiet">Check the reference, or clear the filters.</p>
        <div className="dr-acts">
          <button
            type="button"
            className="dr-btn dr-btn--white dr-btn--small"
            onClick={onClear}
          >
            Clear
          </button>
        </div>
      </section>
    ) : (
      <section className="dr-card dr-give__none dr-gifts__none">
        <Heart mood="wonder" />
        <p className="dr-lead">No gifts yet</p>
        <p className="dr-quiet">They show here as people give.</p>
        {onShare && (
          <div className="dr-acts dr-acts--middle">
            <button
              type="button"
              className="dr-btn dr-btn--white"
              onClick={onShare}
            >
              Share your giving page
            </button>
          </div>
        )}
      </section>
    );
  return (
    <>
      <section ref={list} className="dr-card" aria-label="Gifts, newest first">
        {groupGifts(rows, today).map(({ title, gifts }) => (
          <section key={title} className="dr-group">
            <div className="dr-group__top">
              <h2>{title}</h2>
            </div>
            {gifts.map((gift) => (
              <GiftButton
                key={gift.id}
                gift={gift}
                when={timeOf(gift.createdAt)}
                branches={branches}
                onOpen={onOpen}
              />
            ))}
          </section>
        ))}
      </section>
      {next && (
        <>
          {failed && (
            <p className="dr-gifts__rest" role="alert">
              The rest didn’t load.
            </p>
          )}
          <button
            type="button"
            className="dr-btn dr-btn--ground dr-btn--full"
            disabled={!online}
            aria-busy={busy}
            onClick={() => void showMore()}
          >
            {failed ? 'Try again' : 'Show more'}
          </button>
        </>
      )}
    </>
  );
}

function Filters({
  lists,
  branches,
  filters,
  onClose,
  onShow,
}: {
  lists: ReturnType<typeof useLists>;
  branches: boolean;
  filters: GiftFilters;
  onClose: () => void;
  onShow: (chosen: GiftFilters) => void;
}) {
  const [chosen, setChosen] = useState(filters);
  const [today] = useState(() => lagosToday());
  const pick = (
    name: 'categoryId' | 'branchId' | 'status',
    label: string,
    all: string,
    options: readonly { id: string; name: string }[],
  ): ReactNode => (
    <>
      <label className="dr-field" htmlFor={`dr-gifts-${name}`}>
        {label}
      </label>
      <select
        id={`dr-gifts-${name}`}
        className="dr-input"
        value={chosen[name]}
        onChange={(event) =>
          setChosen({ ...chosen, [name]: event.target.value })
        }
      >
        <option value="">{all}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </>
  );
  const day = (name: 'from' | 'to', label: string) => (
    <div>
      <Field
        label={label}
        type="date"
        max={today}
        min={name === 'to' ? chosen.from : undefined}
        value={chosen[name]}
        onChange={(event) =>
          setChosen({ ...chosen, [name]: event.target.value })
        }
      />
    </div>
  );
  return (
    <SetSheet title="Filter gifts" onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onShow(chosen);
        }}
      >
        {pick('categoryId', 'What it was for', 'Everything', lists.categories)}
        {branches && pick('branchId', 'Branch', 'Every branch', lists.branches)}
        {pick(
          'status',
          'Status',
          'Any',
          GIFT_STATUSES.map((status: GiftStatus) => ({
            id: status,
            name: STATUS_WORDS[status],
          })).sort(
            (a, b) =>
              Number(b.id === 'successful') - Number(a.id === 'successful'),
          ),
        )}
        <div className="dr-gifts__dates">
          {day('from', 'From')}
          {day('to', 'To')}
        </div>
        <Main>Show gifts</Main>
      </form>
    </SetSheet>
  );
}
