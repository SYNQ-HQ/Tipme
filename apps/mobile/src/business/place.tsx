import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { StyleSheet, View } from 'react-native';
import type { BusinessDetail } from '@tipme/contracts';
import { useBusinessMoney } from '@/app/dashboard/business/sections/use-business-money';
import { useBusinessPage } from '@/app/dashboard/business/use-business-page';
import { useStaff } from '@/components/dashboard-poster/business/use-business-poster';
import {
  useCodes,
  useInvitations,
} from '@/components/dashboard-redesign/business-reads';
import { currentWeek } from '@/lib/business/insights-api';
import { standing } from '~/shell/standing';
import { Section } from '~/ui/list';
import { Alone, LoadFailed, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useManagers } from './use-managers';
import { usePlan, type PlanModel } from './use-plan';
import { useWeek } from './use-week';

export type Page = ReturnType<typeof useBusinessPage>;
type Money = ReturnType<typeof useBusinessMoney>;
interface Lists {
  id: string;
  staff: ReturnType<typeof useStaff>;
  managers: ReturnType<typeof useManagers>;
  invitations: ReturnType<typeof useInvitations>;
  codes: ReturnType<typeof useCodes>;
  week: ReturnType<typeof useWeek>;
}
interface Of<T> {
  id: string;
  is: T;
}
interface All {
  page: Page | null;
  lists: Lists | null;
  money: Of<Money> | null;
  plan: Of<PlanModel> | null;
  /** Reads which businesses they run afresh. */
  again: () => void;
}
const Here = createContext<All>({
  page: null,
  lists: null,
  money: null,
  plan: null,
  again: () => undefined,
});

/**
 * One business on the iPhone, and all its pages share about it: its tabs and sheets are screens of their own,
 * and nothing is read again between them. Every read and rule is the website's own hooks'. They are run by
 * components beside the pages, not around them: trying one again starts it afresh, and the pages stay open.
 */
export function BusinessPlace({ children }: { children: ReactNode }) {
  const [round, setRound] = useState(0);
  const [visit, setVisit] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  const [lists, setLists] = useState<Lists | null>(null);
  const [money, setMoney] = useState<Of<Money> | null>(null);
  const [plan, setPlan] = useState<Of<PlanModel> | null>(null);
  const again = useCallback(() => {
    setPage(null);
    setRound((n) => n + 1);
  }, []);
  // Back from our payment partner's page: read afresh, as the website's own page is.
  useEffect(() => {
    const back = () => setVisit((n) => n + 1);
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);
  const chosen = page?.chosen ?? null;
  useEffect(() => {
    standing.at = chosen && `business-${chosen}`;
    return () => {
      standing.at = null;
    };
  }, [chosen]);
  const detail = page?.detail ?? null;
  const all = useMemo(
    () => ({ page, lists, money, plan, again }),
    [page, lists, money, plan, again],
  );
  return (
    <>
      <ReadPage key={round} tell={setPage} />
      {detail && (
        <ReadLists key={detail.id} business={detail} tell={setLists} />
      )}
      {detail?.you.role === 'owner' && (
        <ReadMoney
          key={`money ${detail.id} ${visit}`}
          id={detail.id}
          reason={detail.suspendedReason}
          tell={setMoney}
        />
      )}
      {detail?.plan && page && (
        <ReadPlan
          key={`plan ${detail.id}`}
          business={detail}
          refresh={page.refresh}
          tell={setPlan}
        />
      )}
      <Here value={all}>{children}</Here>
    </>
  );
}

const ReadPage = memo(function ReadPage({
  tell,
}: {
  tell: (page: Page) => void;
}) {
  const page = useBusinessPage();
  // Whatever changed in it: it draws nothing itself, and is not drawn again by telling.
  useEffect(() => tell(page));
  return null;
});
const ReadLists = memo(function ReadLists({
  business,
  tell,
}: {
  business: BusinessDetail;
  tell: (lists: Lists) => void;
}) {
  const staff = useStaff(business);
  const managers = useManagers(business.id);
  const invitations = useInvitations(business.id);
  const codes = useCodes(business);
  const week = useWeek(business, currentWeek());
  useEffect(() =>
    tell({ id: business.id, staff, managers, invitations, codes, week }),
  );
  return null;
});
const ReadMoney = memo(function ReadMoney({
  id,
  reason,
  tell,
}: {
  id: string;
  reason?: string;
  tell: (money: Of<Money>) => void;
}) {
  const is = useBusinessMoney(id, reason);
  useEffect(() => tell({ id, is }));
  return null;
});
const ReadPlan = memo(function ReadPlan({
  business,
  refresh,
  tell,
}: {
  business: BusinessDetail;
  refresh: () => void;
  tell: (plan: Of<PlanModel>) => void;
}) {
  const is = usePlan(business, refresh);
  useEffect(() => tell({ id: business.id, is }));
  return null;
});

/** The business that is open, with everything read about it. */
export interface InBusiness extends Omit<Lists, 'id'> {
  business: BusinessDetail;
  page: Page;
  owner: boolean;
  /** Undefined until it is read; null for whoever isn't an owner. */
  money: Money | null | undefined;
  /** Null while Business Pro is switched off, and until it is read. */
  plan: PlanModel | null;
  placeName: (id?: string) => string;
  /** The team and the invitations: after one of them changed. */
  reloadTeam: () => void;
}

/** What there is before a business can be drawn: loading, one that didn't load, or none. */
export type Without = 'loading' | 'failed' | 'gone' | 'none';
export function useBusinessHere(): {
  here: InBusiness | null;
  without: Without;
  page: Page | null;
  retry: () => Promise<void>;
} {
  const { page, lists, money, plan, again } = useContext(Here);
  const detail = page?.detail ?? null;
  const here = useMemo((): InBusiness | null => {
    if (!detail || !page || lists?.id !== detail.id) return null;
    const owner = detail.you.role === 'owner';
    return {
      ...lists,
      business: detail,
      page,
      owner,
      money: !owner ? null : money?.id === detail.id ? money.is : undefined,
      plan: detail.plan && plan?.id === detail.id ? plan.is : null,
      placeName: (id) =>
        detail.locations.find((place) => place.id === id)?.name ?? '',
      reloadTeam: () => {
        lists.staff.reload();
        lists.invitations.reload();
        page.refresh();
      },
    };
  }, [detail, page, lists, money, plan]);
  const without: Without = !page
    ? 'loading'
    : page.roles === null || page.failed
      ? 'failed'
      : page.plan && page.missing
        ? 'gone'
        : page.roles && !page.current
          ? 'none'
          : 'loading';
  return {
    here,
    without,
    page,
    // Which businesses they run is read once, so trying that again starts afresh.
    retry: async () => (page?.failed ? page.refresh() : again()),
  };
}

/** A page of the business. Until there is one to draw, the page says so in its place. */
export function inBusiness<Own extends object = object>(
  title: string,
  Draw: (here: InBusiness & Own) => ReactNode,
  { small = true, rows = 4 }: { small?: boolean; rows?: number } = {},
) {
  return function BusinessPage(own: Own) {
    const { here } = useBusinessHere();
    // Another business starts afresh.
    if (here) return <Draw key={here.business.id} {...here} {...own} />;
    return <Wait title={title} small={small} rows={rows} />;
  };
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
  const { without, retry } = useBusinessHere();
  if (without === 'loading')
    return (
      <Screen title={title} small={small}>
        <Section>
          <RowBones rows={rows} label="Loading your business" />
        </Section>
      </Screen>
    );
  return (
    <Screen title={title} small={small} middle={without !== 'failed'}>
      {without === 'failed' ? <LoadFailed onRetry={retry} /> : <Nothing />}
    </Screen>
  );
}
/** They run none, or not the one a link named. */
export function Nothing() {
  const { without, page } = useBusinessHere();
  if (without === 'gone')
    return (
      <Alone
        icon="shop"
        title="We can’t find this business"
        body="You may not run it any more."
      >
        {page?.current && (
          <Button
            label="See your businesses"
            kind="purple"
            href="/dashboard/more"
          />
        )}
      </Alone>
    );
  return (
    <Alone
      icon="shop"
      title="You don’t run a business on TipMe"
      body="Add yours so customers can tip your staff."
    >
      {page?.signup && (
        <View style={styles.wide}>
          <Button
            label="Create your business"
            kind="purple"
            href="/dashboard/business/apply"
          />
        </View>
      )}
    </Alone>
  );
}

const styles = StyleSheet.create({ wide: { alignItems: 'center' } });
