import {
  useFocusEffect,
  useGlobalSearchParams,
  useRouter,
  useSegments,
} from 'expo-router';
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { StyleSheet, View } from 'react-native';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  useGivingSettlement,
  useGivingWithdrawals,
} from '@/app/dashboard/giving/settlement/use-giving-settlement';
import { useGivingAdmins } from '@/app/dashboard/giving/sections/use-giving-admins';
import { useGivingBranches } from '@/app/dashboard/giving/sections/use-giving-branches';
import { useGivingCategories } from '@/app/dashboard/giving/sections/use-giving-categories';
import { useGivingPage } from '@/app/dashboard/giving/use-giving-page';
import { useJoinInvitation } from '@/app/dashboard/giving/use-join-invitation';
import type { BankHandle } from '@/lib/giving/giving-settlement-api';
import {
  mayReadSettlement,
  readsOrganisationMoney,
} from '@/lib/giving/giving-settlement-view';
import { givingHomeState } from '@/lib/poster-giving-states';
import { givingPartsFor, type GivingPart } from '@/lib/redesign-giving';
import { hasArrived, type KeptRequest } from '@/lib/redesign-giving-money';
import { standing } from '~/shell/standing';
import { ListRow, Section } from '~/ui/list';
import { Alone, LoadFailed, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { REGISTER } from './places';

const AT = '/dashboard/giving';
export type Page = ReturnType<typeof useGivingPage>;
type Money = ReturnType<typeof useGivingSettlement>;
type Withdrawals = ReturnType<typeof useGivingWithdrawals>;
type Join = ReturnType<typeof useJoinInvitation>;
export type Cats = ReturnType<typeof useGivingCategories>;
export type Branches = ReturnType<typeof useGivingBranches>;
export type People = ReturnType<typeof useGivingAdmins>;
/** A withdrawal with no answer yet, and the ones the list had before it. */
export type Asking = {
  kept: KeptRequest | null;
  known: ReadonlySet<string> | null;
};
interface Of<T> {
  id: string;
  is: T;
}
type List = 'cats' | 'branches' | 'people';
interface All {
  page: Page | null;
  join: Join | null;
  money: Of<Money> | null;
  withdrawals: Of<Withdrawals> | null;
  cats: Of<Cats> | null;
  branches: Of<Branches> | null;
  people: Of<People> | null;
  /** A page needs one of its lists: from then on it is kept, for that page and for the sheet over it. */
  want: (list: List) => void;
  /** Reads which organisations they run afresh. */
  again: () => void;
}
const Here = createContext<All>({
  page: null,
  join: null,
  money: null,
  withdrawals: null,
  cats: null,
  branches: null,
  people: null,
  want: () => undefined,
  again: () => undefined,
});
const AskingRef = createContext<RefObject<Asking> | null>(null);

/**
 * One organisation on the iPhone, and all its pages share about it: its tabs and sheets are screens of their
 * own, and nothing is read again between them. Every read and rule is the website's own hooks'. As with a
 * business (business/place.ios.tsx) they are run beside the pages, not around them.
 */
export function GivingPlace({ children }: { children: ReactNode }) {
  const [round, setRound] = useState(0);
  const [links, setLinks] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  const [join, setJoin] = useState<Join | null>(null);
  const [money, setMoney] = useState<Of<Money> | null>(null);
  const [withdrawals, setWithdrawals] = useState<Of<Withdrawals> | null>(null);
  const [cats, setCats] = useState<Of<Cats> | null>(null);
  const [branches, setBranches] = useState<Of<Branches> | null>(null);
  const [people, setPeople] = useState<Of<People> | null>(null);
  const [wanted, setWanted] = useState<readonly List[]>([]);
  const want = useCallback(
    (list: List) =>
      setWanted((was) => (was.includes(list) ? was : [...was, list])),
    [],
  );
  const asked = useAsked();
  const again = useCallback(() => {
    setPage(null);
    setRound((n) => n + 1);
  }, []);
  // An invitation's link, opened while this is already up.
  useEffect(() => {
    const link = () => setLinks((n) => n + 1);
    window.addEventListener('hashchange', link);
    return () => window.removeEventListener('hashchange', link);
  }, []);
  const chosen = page?.chosen ?? null;
  useEffect(() => {
    standing.at = chosen && `giving-${chosen}`;
    return () => {
      standing.at = null;
    };
  }, [chosen]);
  const detail = page?.detail ?? null;
  const all = useMemo(
    () => ({
      page,
      join,
      money,
      withdrawals,
      cats,
      branches,
      people,
      want,
      again,
    }),
    [page, join, money, withdrawals, cats, branches, people, want, again],
  );
  const reads = page && detail && detail.status !== 'pending';
  return (
    <>
      <ReadPage key={round} asked={asked} tell={setPage} />
      {/* Joining reads what they run again, so it waits for that. */}
      {page && (
        <ReadJoin
          key={`join ${links}`}
          onJoined={page.readRoles}
          tell={setJoin}
        />
      )}
      {/* A withdrawal is asked for in a sheet, and may still be unanswered when it is closed. */}
      <KeepsAsking key={`asking ${detail?.id}`}>
        {reads && mayReadSettlement(detail.role) && (
          <ReadMoney
            key={`money ${detail.id}`}
            organisation={detail}
            bank={page.bank}
            tell={setMoney}
          />
        )}
        {reads &&
          readsOrganisationMoney(detail.role) &&
          money?.id === detail.id && (
            <ReadWithdrawals
              // One was asked for: from the top again.
              key={`withdrawals ${detail.id} ${money.is.asked}`}
              id={detail.id}
              at={money.is.updatedAt?.getTime() ?? 0}
              tell={setWithdrawals}
            />
          )}
        {detail && wanted.includes('cats') && (
          <ReadCats
            key={`cats ${detail.id}`}
            organisation={detail}
            tell={setCats}
          />
        )}
        {page && detail && wanted.includes('branches') && (
          <ReadBranches
            key={`branches ${detail.id}`}
            organisation={detail}
            onChange={page.onChange}
            tell={setBranches}
          />
        )}
        {detail && wanted.includes('people') && (
          <ReadPeople
            key={`people ${detail.id}`}
            organisation={detail}
            tell={setPeople}
          />
        )}
        <Here value={all}>{children}</Here>
      </KeepsAsking>
    </>
  );
}

/** The organisation the address names, while the address is one of Giving's. */
function useAsked(): string | undefined {
  const { org, organisation } = useGlobalSearchParams<{
    org?: string;
    organisation?: string;
  }>();
  const giving = (useSegments() as string[])[1] === 'giving';
  return giving ? (org ?? organisation) : undefined;
}

const ReadPage = memo(function ReadPage({
  asked,
  tell,
}: {
  asked: string | undefined;
  tell: (page: Page) => void;
}) {
  const page = useGivingPage();
  const followed = useRef<string | undefined>(undefined);
  // Whatever changed in it: it draws nothing itself, and is not drawn again by telling.
  useEffect(() => {
    const { roles } = page;
    if (asked && roles && followed.current !== asked) {
      followed.current = asked;
      const theirs = roles.organisations.some(({ id }) => id === asked);
      if (theirs ? page.chosen !== asked : !page.foreign) {
        // Followed, it is drawn again: until then the first one they run would show in its place.
        page.follow(asked);
        return;
      }
    }
    tell(page);
  });
  return null;
});
const ReadJoin = memo(function ReadJoin({
  onJoined,
  tell,
}: {
  onJoined: (id: string) => void;
  tell: (join: Join) => void;
}) {
  const join = useJoinInvitation(onJoined);
  useEffect(() => tell(join));
  return null;
});
const ReadMoney = memo(function ReadMoney({
  organisation,
  bank: { reload: readBank },
  tell,
}: {
  organisation: GivingOrganisationDetail;
  bank: BankHandle;
  tell: (money: Of<Money>) => void;
}) {
  const is = useGivingSettlement(organisation);
  const { id } = organisation;
  useEffect(() => tell({ id, is }));
  // Whenever the totals are read again the bank is too: it says whether withdrawing waits, and reading it
  // moves an unfinished one on.
  const at = is.updatedAt?.getTime() ?? 0;
  const last = useRef(0);
  useEffect(() => {
    if (last.current && at !== last.current) void readBank();
    last.current = at;
  }, [at, readBank]);
  return null;
});
const ReadWithdrawals = memo(function ReadWithdrawals({
  id,
  at,
  tell,
}: {
  id: string;
  /** When the totals were last read: the list is read again with them. */
  at: number;
  tell: (withdrawals: Of<Withdrawals>) => void;
}) {
  const read = useGivingWithdrawals(id);
  const { rows, load, more } = read;
  const askingRef = useAskingRef();
  const seen = useRef(at);
  const readOn = useRef(false);
  useEffect(() => {
    if (seen.current === at) return;
    seen.current = at;
    // Unless someone has read on past the first page.
    if (!readOn.current) void load();
  }, [at, load]);
  // A request whose answer never came is in the list now: the next is a new one.
  useEffect(() => {
    if (!rows) return;
    const { kept, known } = askingRef.current;
    askingRef.current = {
      kept: kept && hasArrived(kept, rows, known) ? null : kept,
      known: new Set([...(known ?? []), ...rows.map((row) => row.groupId)]),
    };
  }, [rows, askingRef]);
  useEffect(() =>
    tell({
      id,
      is: {
        ...read,
        more: async () => {
          readOn.current = true;
          await more();
        },
      },
    }),
  );
  return null;
});

const ReadCats = memo(function ReadCats({
  organisation,
  tell,
}: {
  organisation: GivingOrganisationDetail;
  tell: (cats: Of<Cats>) => void;
}) {
  const is = useGivingCategories(organisation, KEEP);
  useEffect(() => tell({ id: organisation.id, is }));
  return null;
});
const ReadBranches = memo(function ReadBranches({
  organisation,
  onChange,
  tell,
}: {
  organisation: GivingOrganisationDetail;
  onChange: Page['onChange'];
  tell: (branches: Of<Branches>) => void;
}) {
  const is = useGivingBranches({ organisation, onChange }, KEEP);
  useEffect(() => tell({ id: organisation.id, is }));
  return null;
});
const ReadPeople = memo(function ReadPeople({
  organisation,
  tell,
}: {
  organisation: GivingOrganisationDetail;
  tell: (people: Of<People>) => void;
}) {
  const is = useGivingAdmins(organisation, KEEP);
  useEffect(() => tell({ id: organisation.id, is }));
  return null;
});
/** A later read that fails leaves what is shown. */
const KEEP = { keep: true };

/** What people give to: null until the first page that asks for it has it. */
export function useCats(): Cats | null {
  const { cats, page, want } = useContext(Here);
  useEffect(() => want('cats'), [want]);
  return cats && cats.id === page?.detail?.id ? cats.is : null;
}
/** Its branches, in the same way. */
export function useBranches(): Branches | null {
  const { branches, page, want } = useContext(Here);
  useEffect(() => want('branches'), [want]);
  return branches && branches.id === page?.detail?.id ? branches.is : null;
}
/** Who helps run it, and who is asked to. */
export function usePeople(): People | null {
  const { people, page, want } = useContext(Here);
  useEffect(() => want('people'), [want]);
  return people && people.id === page?.detail?.id ? people.is : null;
}

function KeepsAsking({ children }: { children: ReactNode }) {
  const ref = useRef<Asking>({ kept: null, known: null });
  return <AskingRef value={ref}>{children}</AskingRef>;
}
export function useAskingRef(): RefObject<Asking> {
  const ref = useContext(AskingRef);
  if (!ref) throw new Error('Outside GivingPlace');
  return ref;
}

/** The organisation that is open, with everything read about it. */
export interface InGiving {
  organisation: GivingOrganisationDetail;
  page: Page;
  /** Whether a part of it is theirs to see. */
  has: (part: GivingPart) => boolean;
  /** Undefined until it is read; null for someone it isn't for, and before TipMe has checked it. */
  money: Money | null | undefined;
  withdrawals: Withdrawals | null;
}

/** What the Page tab holds: someone with none of it has no such tab. */
export const ON_PAGE = ['details', 'cats', 'branches', 'plan'] as const;

/** What there is before an organisation can be drawn. */
export type Without = 'loading' | 'failed' | 'lost' | 'none' | 'join';
export function useGivingHere(): {
  here: InGiving | null;
  without: Without;
  page: Page | null;
  join: Join | null;
  retry: () => Promise<void>;
} {
  const { page, join, money, withdrawals, again } = useContext(Here);
  const detail = page?.detail ?? null;
  const here = useMemo((): InGiving | null => {
    if (!detail || !page || page.foreign) return null;
    const { id, role, status } = detail;
    const parts = givingPartsFor(role).map((part) => part.id);
    return {
      organisation: detail,
      page,
      has: (part) => parts.includes(part),
      money:
        !mayReadSettlement(role) || status === 'pending'
          ? null
          : money?.id === id
            ? money.is
            : undefined,
      withdrawals: withdrawals?.id === id ? withdrawals.is : null,
    };
  }, [detail, page, money, withdrawals]);
  const state = givingHomeState({
    roles: page?.roles,
    foreign: page?.foreign ?? false,
    hasEntry:
      page?.roles?.organisations.some(({ id }) => id === page.chosen) ?? false,
    hasCurrent: Boolean(page?.current),
    hasDetail: detail !== null,
    joinPending: Boolean(join && (join.code !== null || join.line.text)),
  });
  return {
    here,
    without:
      state === 'loaded' || state === 'orgLoading'
        ? 'loading'
        : // Which ones they run didn't load, or Giving is off: neither says the link was wrong.
          state === 'lost' && !page?.foreign
          ? 'failed'
          : state,
    page,
    join,
    retry: async () => (page?.roles ? page.retry() : again()),
  };
}

/** A page of the organisation. Until there is one to draw, the page says so in its place. */
export function inGiving<Own extends object = object>(
  title: string,
  Draw: (here: InGiving & Own) => ReactNode,
  {
    part,
    small = true,
    rows = 4,
  }: {
    /** What it is a page of. Of more than one: any of them being theirs opens it. */
    part?: GivingPart | readonly GivingPart[];
    small?: boolean;
    rows?: number;
  } = {},
) {
  return function GivingPage(own: Own) {
    const { here } = useGivingHere();
    if (!here) return <Wait title={title} small={small} rows={rows} />;
    if (part && ![part].flat().some(here.has)) return <ToHome />;
    // Another organisation starts afresh.
    return <Draw key={here.organisation.id} {...here} {...own} />;
  };
}
/**
 * Not theirs to see: what they may see is on Home. Only once it is the page on screen: the phone draws the
 * tabs beside it too, and one of those must not take someone off the page they opened.
 */
function ToHome() {
  const router = useRouter();
  useFocusEffect(useCallback(() => router.dismissTo(AT as never), [router]));
  return null;
}
export function Wait({
  title,
  small,
  rows,
}: {
  title: string;
  small: boolean;
  rows: number;
}) {
  const { without, retry } = useGivingHere();
  return (
    <Screen
      title={title}
      small={small}
      middle={without !== 'failed' && without !== 'loading'}
    >
      {without === 'loading' ? (
        <Section>
          <RowBones rows={rows} label="Loading your organisation" />
        </Section>
      ) : without === 'failed' ? (
        <LoadFailed onRetry={retry} />
      ) : (
        <Nothing />
      )}
    </Screen>
  );
}

const JOIN = GIVING_COPY.setup.join;
/** They run none, or not the one a link named; or an invitation is all there is. */
export function Nothing() {
  const { without, page, join } = useGivingHere();
  if (without === 'lost')
    return (
      <Alone
        icon="tips"
        title="We can’t find this organisation"
        body="You may not run it any more."
      >
        {(page?.roles?.organisations.length ?? 0) > 0 && (
          <View style={styles.wide}>
            <Button
              label="See your organisations"
              kind="purple"
              href="/dashboard/more"
            />
          </View>
        )}
      </Alone>
    );
  if (without === 'join' && join) {
    const { code, busy, line, answer } = join;
    return code ? (
      <Alone icon="tips" title={JOIN.title} body={line.text || JOIN.body}>
        <View style={styles.wide}>
          <Button
            label={JOIN.accept}
            kind="purple"
            busy={busy}
            onPress={() => void answer(true)}
          />
          <Button
            label={JOIN.decline}
            kind="plain"
            disabled={busy}
            onPress={() => void answer(false)}
          />
        </View>
      </Alone>
    ) : (
      <Alone icon="tips" title={line.text} />
    );
  }
  return (
    <Alone
      icon="tips"
      title="Take gifts for your organisation"
      body="For churches, mosques, charities and other groups. People give with a link or a code."
    >
      <View style={styles.wide}>
        <Button label="Add your organisation" kind="purple" href={REGISTER} />
      </View>
    </Alone>
  );
}

/** An invitation to help run another one, answered on the Home of the one that is open. */
export function Invitation() {
  const { join } = useGivingHere();
  if (!join || (!join.code && !join.line.text)) return null;
  const { code, busy, line, answer } = join;
  if (!code)
    return (
      <Section>
        <ListRow title={line.text} />
      </Section>
    );
  return (
    <Section
      foot={line.text || undefined}
      bad={line.tone === 'error'}
      testID="giving-invitation"
    >
      <ListRow title={JOIN.title} small={JOIN.body} />
      <ListRow
        title={JOIN.accept}
        ink="link"
        busy={busy}
        onPress={() => void answer(true)}
      />
      <ListRow
        title={JOIN.decline}
        ink="link"
        busy={busy}
        onPress={() => void answer(false)}
      />
    </Section>
  );
}

const styles = StyleSheet.create({ wide: { alignItems: 'center', gap: 10 } });
