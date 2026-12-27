'use client';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import type {
  GivingOrganisationDetail,
  GivingOverview,
  MyGivingRoles,
  OrganisationSettlement,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import { useGivingPage } from '@/app/dashboard/giving/use-giving-page';
import { useJoinInvitation } from '@/app/dashboard/giving/use-join-invitation';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { usePanel } from '@/components/dashboard/use-panel';
import { givingHref, overviewPath } from '@/lib/giving/dashboard-api';
import { lagosToday, periodRange } from '@/lib/giving/dashboard-period';
import { settlementPath } from '@/lib/giving/giving-settlement-api';
import { readsOrganisationMoney } from '@/lib/giving/giving-settlement-view';
import { dateTimeOf } from '@/lib/lagos-time';
import { isGivingHomePath } from '@/lib/poster-giving';
import { givingHomeState } from '@/lib/poster-giving-states';
import {
  givingHubLines,
  givingInside,
  givingNotice,
  givingPartOf,
  givingPartsFor,
  roleLine,
  type GivingInside,
  type GivingPart,
} from '@/lib/redesign-giving';
import { insideTitle } from '@/lib/redesign-giving-details';
import { GivingBranches } from './giving-branches';
import { GivingCats } from './giving-cats';
import { GivingCodes } from './giving-codes';
import { GivingDetails } from './giving-details';
import { GiftSheet, useOpenGift } from './giving-gift';
import { GiftButton, GivingGifts, seesBranches } from './giving-gifts';
import { GivingGiven } from './giving-given';
import { GivingMoney } from './giving-money';
import { GivingNotices } from './giving-notices';
import { GivingPeople } from './giving-people';
import {
  useAnyGifts,
  usePeople,
  useRouteWaits,
  useShowing,
  useTakesGifts,
} from './giving-reads';
import { GivingToday } from './giving-today';
import { Heart } from './heart';
import { RedesignLost } from './lost';
import { Bone, LoadFailedCard, Money, Tag } from './parts';
import { SetRow, SetSheet } from './settings-parts';
import { Toast, copyLink, useToast } from './toast';
import { useWide } from './use-wide';

function onHash(tell: () => void) {
  window.addEventListener('hashchange', tell);
  window.addEventListener('popstate', tell);
  return () => {
    window.removeEventListener('hashchange', tell);
    window.removeEventListener('popstate', tell);
  };
}

/**
 * The redesigned Giving, for the people who run an organisation (batch 9, approved 27 Dec 2026). A
 * phone opens a list that says how each part stands; a computer keeps the list beside the part, on
 * what was given first. Every read, rule and request is today's own. Next keeps a page you left
 * hidden in the document: draw nothing behind another screen.
 */
export function RedesignGiving() {
  return isGivingHomePath(usePathname()) ? <Giving /> : null;
}

const Title = () => (
  <div className="dr-title">
    <h1>Giving</h1>
  </div>
);

const Loading = () => (
  <>
    <Title />
    <div role="status" className="dr-panel dr-bones">
      <span className="sr-only">Loading your organisation</span>
      <Bone height={28} width="50%" />
      <Bone height={60} />
      <Bone height={44} />
      <Bone height={44} />
    </div>
  </>
);

function Giving() {
  const page = useGivingPage();
  const { roles, chosen, foreign, current, detail } = page;
  const join = useJoinInvitation((id) => page.readRoles(id));
  const entry = roles?.organisations.find(({ id }) => id === chosen);
  const { text, say } = useToast();
  // A notice or the account menu may name another organisation while this page stays open: the
  // screen always shows the one in the address.
  const asked = useSearchParams().get('org');
  const { follow } = page;
  const followed = useRef(asked);
  useEffect(() => {
    if (asked === followed.current) return;
    followed.current = asked;
    if (asked) follow(asked);
  }, [asked, follow]);
  const state = givingHomeState({
    roles,
    foreign,
    hasEntry: entry !== undefined,
    hasCurrent: current !== null,
    hasDetail: detail !== null,
    joinPending: join.code !== null || join.line.text !== '',
  });
  if (state === 'lost') return <RedesignLost />;
  const invitation = (
    <Invitation key="join" join={join} alone={state === 'join'} />
  );
  return (
    <>
      {state === 'join' && !join.code && <Title />}
      {invitation}
      {state === 'loading' || state === 'orgLoading' ? (
        <Loading />
      ) : state === 'none' ? (
        <section className="dr-card dr-give__none">
          <Heart mood="glad" />
          <h1>Take gifts for your organisation</h1>
          <p className="dr-quiet">
            For churches, mosques, charities and other groups. People give with
            a link or a code.
          </p>
          <div className="dr-acts dr-acts--middle">
            <Link
              className="dr-btn dr-btn--white"
              href="/dashboard/giving/register"
            >
              Add your organisation
            </Link>
          </div>
        </section>
      ) : state === 'failed' ? (
        <>
          <Title />
          <LoadFailedCard onRetry={async () => page.retry()} />
        </>
      ) : (
        detail && (
          <Open
            key={detail.id}
            organisation={detail}
            organisations={roles!.organisations}
            logo={page.logo}
            bank={page.bank}
            choose={page.choose}
            onChange={page.onChange}
            refresh={page.refresh}
            say={say}
          />
        )
      )}
      <Toast text={text} />
    </>
  );
}

const JOIN = GIVING_COPY.setup.join;

/** `#join=<code>`: accept or decline with this account. The link doesn't say whose it is. */
function Invitation({
  join: { code, busy, line, answer },
  alone,
}: {
  join: ReturnType<typeof useJoinInvitation>;
  /** Nothing else to show: this is the page. */
  alone: boolean;
}) {
  if (!code)
    return line.text ? (
      <section
        className="dr-panel dr-biz__slip"
        role={line.tone === 'error' ? 'alert' : 'status'}
      >
        <p>{line.text}</p>
        {alone && (
          <div className="dr-acts">
            <Link className="dr-btn dr-btn--quiet" href="/dashboard">
              Go home
            </Link>
          </div>
        )}
      </section>
    ) : null;
  const Heading = alone ? 'h1' : 'h2';
  return (
    <section className="dr-panel dr-give__join">
      <Heading>{JOIN.title}</Heading>
      <p className="dr-soft">{JOIN.body}</p>
      {line.text && (
        <p className="dr-problem" role="alert">
          {line.text}
        </p>
      )}
      <button
        type="button"
        className="dr-btn dr-btn--purple dr-btn--full"
        disabled={busy}
        onClick={() => void answer(true)}
      >
        {JOIN.accept}
      </button>
      <button
        type="button"
        className="dr-btn dr-btn--quiet dr-btn--full"
        disabled={busy}
        onClick={() => void answer(false)}
      >
        {JOIN.decline}
      </button>
    </section>
  );
}

function Open({
  organisation,
  organisations,
  logo,
  bank,
  choose,
  onChange,
  refresh,
  say,
}: SectionHandles & {
  organisations: MyGivingRoles['organisations'];
  logo: string | null;
  choose: (id: string) => void;
  refresh: () => Promise<void>;
  say: (words: string) => void;
}) {
  const { id, name, role, status } = organisation;
  // The app's own links (the bell's) move without a hashchange, but give new search params: that
  // draws this again, and the hash, read by a new function each time, is read once more after.
  const named = useSearchParams().get('org');
  const hash = useSyncExternalStore(
    onHash,
    () => location.hash,
    () => '',
  );
  // "Skip to content" goes to #main on whichever part is open: it never closes it.
  const [kept, setKept] = useState(hash);
  if (hash !== '#main' && hash !== kept) setKept(hash);
  const wide = useWide();
  const parts = givingPartsFor(role);
  const address = hash === '#main' ? kept : hash;
  const asked = givingPartOf(address);
  const part =
    parts.find((entry) => entry.id === asked)?.id ?? (wide ? 'given' : null);
  // A page inside the part, with the part itself the way back.
  const inside = part === 'details' ? givingInside(address) : null;
  const place = inside ?? part;
  // A part stays in the page once opened, so what was typed in it, or an invitation link shown only
  // once, is still there on the way back.
  const [opened, setOpened] = useState<readonly GivingPart[]>([]);
  if (part && !opened.includes(part)) setOpened([...opened, part]);
  const [switching, setSwitching] = useState(false);
  const gift = useOpenGift();

  const ownBank = bank.read.kind === 'ready' ? bank.read.bank : undefined;
  const gifts = useAnyGifts(organisation);
  /** Nobody has given yet, or can. */
  const none = status === 'pending' || gifts === false;
  const has = (which: GivingPart) => parts.some(({ id }) => id === which);
  // Only those who set it up are told what stands in the way.
  const taking = useTakesGifts(
    organisation,
    ownBank?.nameCheck ?? 'none',
    has('details') &&
      status === 'verified' &&
      (gifts === false || ownBank === null || ownBank?.nameCheck === 'review'),
  );
  // The list's own lines, and the steps before gifts: read again on the way back to it.
  const showing = useShowing(
    organisation,
    String(part),
    has('cats') && (!part || status === 'pending'),
  );
  const people = usePeople(organisation, String(part), has('people') && !part);
  // Its own account with our payment partner may need the owner before gifts can be taken.
  const routeWaits = useRouteWaits(
    organisation,
    String(part === 'details'),
    role === 'owner' && status === 'verified' && part !== 'details',
  );
  const notice = givingNotice({
    ...organisation,
    bank: status === 'verified' ? ownBank : undefined,
    gifts,
    taking,
  });

  // Back can leave a part with a sheet open in it. Out of sight, it would still hold the page and take
  // no tap: closed, each says so to its own part, as if by its button.
  useEffect(() => {
    document
      .querySelectorAll<HTMLDialogElement>('.dr-setpart [hidden] dialog[open]')
      .forEach((sheet) => sheet.close());
  }, [place]);

  const heading = useRef<HTMLHeadingElement>(null);
  /** The page inside a part has its own on a computer. */
  const insideHeading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(place);
  useEffect(() => {
    // `#verification` and the like go to that section inside its part.
    const section = document.getElementById(location.hash.slice(1));
    if (section && section.id !== 'main')
      section.scrollIntoView({ block: 'start' });
    if (shown.current === place) return;
    shown.current = place;
    if (!section) window.scrollTo(0, 0);
    const top = (inside && insideHeading.current) || heading.current;
    top?.focus({ preventScroll: true });
  }, [place, inside, hash]);

  // Each step back must know whose page it was, so the address names it when there are several.
  const several = organisations.length > 1;
  useEffect(() => {
    if (!several || named) return;
    const url = new URL(location.href);
    url.searchParams.set('org', id);
    history.replaceState(null, '', url);
  }, [several, named, id]);

  const share = async () => {
    const url = `${location.origin}${organisation.links.page}`;
    if (!navigator.share) return void copyLink(url, say);
    try {
      await navigator.share({ url });
    } catch {
      // Closed the share sheet.
    }
  };

  const lines: Record<GivingPart, ReactNode> = givingHubLines({
    ...organisation,
    showing,
    people,
    gifts: none ? false : gifts,
  });
  const dot = (which: GivingPart) =>
    ((which === 'money' && notice === 'bank') ||
      (which === 'details' && (notice === 'more' || routeWaits))) && (
      <i className="dr-need">
        <span className="sr-only">Needs your attention</span>
      </i>
    );
  const title = (which: GivingPart) =>
    parts.find((entry) => entry.id === which)!.title;
  const top = wide || !part;
  // Money says what the bank needs itself.
  const bankSays = notice === 'bank' || notice === 'naming';
  const says = roleLine(role);

  return (
    <div className="dr-biz dr-give">
      {top ? (
        <header className="dr-place__top">
          <BusinessLogoTile name={name} src={logo} className="dr-place__mark" />
          <span className="dr-give__name">
            <h1 ref={heading} tabIndex={-1}>
              {name}
            </h1>
            {says && <small>{says}</small>}
            {status !== 'verified' && (
              <Tag tone={status === 'pending' ? 'wait' : 'bad'}>
                {status === 'pending' ? 'Not verified yet' : 'Paused by TipMe'}
              </Tag>
            )}
          </span>
          <span className="dr-give__top">
            {several && (
              <button
                type="button"
                className="dr-btn dr-btn--small"
                onClick={() => setSwitching(true)}
              >
                Switch
                <span className="sr-only"> organisation</span>
              </button>
            )}
            <Link
              className="dps-icon"
              href={organisation.links.page}
              target="_blank"
              aria-label="See your giving page (opens in a new tab)"
            >
              <NavIcon name="out" />
            </Link>
          </span>
        </header>
      ) : (
        <>
          <a className="dr-setback" href={inside ? '#details' : '#'}>
            <NavIcon name="chev" />
            {inside ? title('details') : name}
          </a>
          <div className="dr-title">
            <h1 ref={heading} tabIndex={-1}>
              {inside ? insideTitle(inside, organisation) : title(part!)}
            </h1>
          </div>
        </>
      )}
      {top && !inside && !(part === 'money' && bankSays) && (
        <GivingNotices
          notice={notice}
          organisation={organisation}
          showing={showing}
          taking={taking}
          onShare={() => void share()}
        />
      )}
      {!part && (
        <>
          {!none && <Glance organisation={organisation} onGift={gift.open} />}
          <nav className="dr-panel dr-setlist" aria-label="Giving">
            {parts
              // The card above the list is the way to it.
              .filter((entry) => entry.id !== 'given')
              .map(({ id: which, title: words }) => (
                <SetRow
                  key={which}
                  title={words}
                  now={
                    which === 'money' && status !== 'pending' ? (
                      notice === 'bank' ? (
                        'Add your bank account'
                      ) : readsOrganisationMoney(role) ? (
                        <Ready id={id} />
                      ) : (
                        'Given, and TipMe’s fees'
                      )
                    ) : (
                      lines[which]
                    )
                  }
                  after={dot(which)}
                  href={`#${which}`}
                />
              ))}
          </nav>
        </>
      )}
      <div className="dr-set" hidden={!part}>
        {wide && (
          <nav className="dr-setnav" aria-label="Giving">
            {parts.map(({ id: which, title: words }) => (
              <a
                key={which}
                href={`#${which}`}
                aria-current={part === which ? 'page' : undefined}
              >
                {words}
                {dot(which)}
              </a>
            ))}
          </nav>
        )}
        <div className="dr-setpart">
          {opened.map((which) => (
            <section
              key={which}
              aria-label={title(which)}
              hidden={which !== part}
            >
              <Part
                part={which}
                organisation={organisation}
                bank={bank}
                onChange={onChange}
                onGift={gift.open}
                toBank={hash === '#bank'}
                toRoute={hash === '#route'}
                shown={which === part}
                inside={which === part ? inside : null}
                wide={wide}
                headingRef={insideHeading}
                say={say}
                refresh={refresh}
                onShare={status === 'pending' ? undefined : () => void share()}
              />
            </section>
          ))}
        </div>
      </div>
      {gift.giftId && (
        <GiftSheet
          key={gift.giftId}
          organisation={organisation}
          giftId={gift.giftId}
          onClose={gift.close}
        />
      )}
      {switching && (
        <Organisations
          here={id}
          all={organisations}
          onClose={() => setSwitching(false)}
          onChoose={(next) => {
            setSwitching(false);
            if (next !== id) choose(next);
          }}
        />
      )}
    </div>
  );
}

/** The parts that have a page of their own until their screens are built, and what each says. */
const ELSEWHERE: Partial<
  Record<
    GivingPart,
    { href: (id: string) => string; words: string; go: string }
  >
> = {
  reports: {
    href: givingHref.reports,
    words: 'Any dates, to print or save.',
    go: 'See reports',
  },
  log: {
    href: givingHref.audit,
    words: 'Who changed what, and when.',
    go: 'See what changed',
  },
};

type OpenGift = ReturnType<typeof useOpenGift>['open'];

function Part({
  part,
  onGift,
  toBank,
  toRoute,
  shown,
  inside,
  wide,
  headingRef,
  say,
  refresh,
  onShare,
  ...handles
}: SectionHandles & {
  part: GivingPart;
  onGift: OpenGift;
  /** The address asks for the bank itself. */
  toBank: boolean;
  /** The address asks how gifts reach them. */
  toRoute: boolean;
  shown: boolean;
  /** The page inside the part that is open. */
  inside: GivingInside | null;
  wide: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  say: (words: string) => void;
  refresh: () => Promise<void>;
  onShare?: () => void;
}) {
  const { organisation } = handles;
  const elsewhere = ELSEWHERE[part];
  if (elsewhere)
    return (
      <section className="dr-panel">
        <p className="dr-soft">{elsewhere.words}</p>
        <div className="dr-acts">
          <Link
            className="dr-btn dr-btn--purple"
            href={elsewhere.href(organisation.id)}
          >
            {elsewhere.go}
          </Link>
        </div>
      </section>
    );
  if (part === 'gifts')
    return (
      <GivingGifts
        organisation={organisation}
        onOpen={onGift}
        onShare={onShare}
      />
    );
  if (part === 'given') return <GivingGiven organisation={organisation} />;
  if (part === 'money')
    return (
      <GivingMoney
        organisation={organisation}
        bank={handles.bank}
        toBank={toBank}
        shown={shown}
      />
    );
  if (part === 'details')
    return (
      <GivingDetails
        inside={inside}
        toRoute={toRoute}
        shown={shown}
        wide={wide}
        headingRef={headingRef}
        say={say}
        refresh={refresh}
        {...handles}
      />
    );
  const list = { organisation, shown, say };
  if (part === 'cats') return <GivingCats {...list} />;
  if (part === 'branches')
    return <GivingBranches {...list} onChange={handles.onChange} />;
  if (part === 'codes') return <GivingCodes {...list} />;
  if (part === 'people') return <GivingPeople {...list} />;
  return <GivingToday part={part} {...handles} />;
}

/** This month and the newest gift, first on a phone. */
function Glance({
  organisation,
  onGift,
}: {
  organisation: GivingOrganisationDetail;
  onGift: OpenGift;
}) {
  const [month] = useState(() => periodRange('month', lagosToday()));
  const { data, error, reload } = usePanel<GivingOverview>(
    overviewPath(organisation.id, month),
  );
  if (!data)
    return error ? (
      <LoadFailedCard onRetry={reload} />
    ) : (
      <section className="dr-card dr-bones" role="status">
        <span className="sr-only">Loading what was given</span>
        <Bone height={24} width="40%" />
        <Bone height={54} width="70%" />
      </section>
    );
  const [newest] = data.recent;
  return (
    <section className="dr-card">
      <div className="dr-card__top">
        <h2>Given this month</h2>
        <a href="#given">See more</a>
      </div>
      <p className="dr-biz__big">
        <Money minor={data.totalMinor} />
      </p>
      <p className="dr-quiet">
        {data.count === 0
          ? 'No gifts this month'
          : `${data.count.toLocaleString('en-NG')} ${data.count === 1 ? 'gift' : 'gifts'}`}
      </p>
      {newest && (
        <GiftButton
          className="dr-give__gift"
          gift={newest}
          when={dateTimeOf(newest.createdAt)}
          branches={seesBranches(organisation)}
          onOpen={onGift}
        />
      )}
    </section>
  );
}

/** What can be withdrawn, under Money's name. */
function Ready({ id }: { id: string }) {
  const { data } = usePanel<OrganisationSettlement>(settlementPath(id));
  if (data?.scope !== 'organisation') return null;
  return (
    <>
      <Money minor={data.totals.pending.inAccountMinor} /> ready
    </>
  );
}

function Organisations({
  here,
  all,
  onClose,
  onChoose,
}: {
  here: string;
  all: MyGivingRoles['organisations'];
  onClose: () => void;
  onChoose: (id: string) => void;
}) {
  return (
    <SetSheet title="Your organisations" onClose={onClose}>
      <ul className="dr-hats">
        {all.map(({ id, name, role }) => (
          <li key={id}>
            <button
              type="button"
              className="dr-hat"
              aria-current={id === here ? 'true' : undefined}
              onClick={() => onChoose(id)}
            >
              <BusinessLogoTile
                name={name}
                src={null}
                className="hat-menu__initial"
              />
              <span>
                <b>{name}</b>
                <small>{roleLine(role) ?? 'You own it'}</small>
              </span>
              {id === here && <NavIcon name="check" />}
            </button>
          </li>
        ))}
      </ul>
      <Link
        className="dr-btn dr-btn--quiet dr-btn--full"
        href="/dashboard/giving/register"
      >
        Add another
      </Link>
    </SetSheet>
  );
}
