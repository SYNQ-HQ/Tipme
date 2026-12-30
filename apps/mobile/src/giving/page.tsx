import { useFocusEffect, useRouter } from 'expo-router';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { useGivingPage } from '@/app/dashboard/giving/use-giving-page';
import { givingHomeState } from '@/lib/poster-giving-states';
import { Heart } from '~/ui/heart';
import { Bones, LoadFailed, Panel } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Acts } from './parts';

export type Page = ReturnType<typeof useGivingPage>;
export type Opened = { page: Page; organisation: GivingOrganisationDetail };

/** This screen's own reads of what the person runs, on the organisation its address names. */
export function useOwnPage(org: string | undefined): Page {
  const page = useGivingPage();
  const followed = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!org || !page.roles || followed.current === org) return;
    followed.current = org;
    page.follow(org);
  }, [org, page]);
  return page;
}

// The web keeps every part on one page, so what one changes the others show at once. Here a part is a
// screen pushed over the one before, which is still there: the new one uses the same reads instead of
// its own, so nothing loads twice and the screen underneath is never out of date.
type Host = { id: symbol; page: Page };
let hosts: readonly Host[] = [];
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function set(next: readonly Host[]): void {
  hosts = next;
  listeners.forEach((tell) => tell());
}
/** Offers this screen's reads to the ones pushed over it. */
export function useOffer(page: Page): void {
  const [id] = useState(() => Symbol('giving'));
  useEffect(() => {
    set([...hosts.filter((host) => host.id !== id), { id, page }]);
  }, [id, page]);
  useEffect(() => () => set(hosts.filter((host) => host.id !== id)), [id]);
}

/** The organisation a screen is about, from the screen under it or read afresh. */
export function WithOrganisation({
  org,
  children,
}: {
  org: string | undefined;
  children: (opened: Opened) => ReactNode;
}) {
  const [under] = useState(
    () => hosts.findLast((host) => host.page.detail?.id === org)?.id,
  );
  const page = useSyncExternalStore(
    subscribe,
    () => hosts.find((host) => host.id === under)?.page,
  );
  if (page?.detail) return children({ page, organisation: page.detail });
  return <Own org={org}>{children}</Own>;
}

function Own({
  org,
  children,
}: {
  org: string | undefined;
  children: (opened: Opened) => ReactNode;
}) {
  const page = useOwnPage(org);
  useOffer(page);
  const state = stateOf(page, false);
  if (state === 'lost') return <Lost />;
  if (state === 'failed') return <Failed page={page} />;
  if (state === 'loaded') return children({ page, organisation: page.detail! });
  // Nobody's organisation: Giving's own first page says what to do.
  if (state === 'none' || state === 'join') return <Lost />;
  return <Loading />;
}

export const stateOf = (page: Page, joinPending: boolean) =>
  givingHomeState({
    roles: page.roles,
    foreign: page.foreign,
    hasEntry:
      page.roles?.organisations.some(({ id }) => id === page.chosen) ?? false,
    hasCurrent: page.current !== null,
    hasDetail: page.detail !== null,
    joinPending,
  });

export const Loading = () => (
  <Screen title="Giving">
    <Panel>
      <Bones
        heights={[28, 60, 44, 44]}
        label="Loading your organisation"
        on="sheet"
      />
    </Panel>
  </Screen>
);

export const Failed = ({ page }: { page: Page }) => (
  <Screen title="Giving">
    <LoadFailed onRetry={async () => page.retry()} />
  </Screen>
);

/** Giving is off, or this isn't an organisation of theirs. */
export function Lost() {
  const t = useTheme();
  const router = useRouter();
  return (
    <Screen testID="giving-lost">
      <Heart mood="wonder" />
      <Txt kind="title" color={t.ink} accessibilityRole="header">
        We can’t find that page
      </Txt>
      <Txt color={t.ink}>
        The link may be old. Your money and your tips are right where you left
        them.
      </Txt>
      <Acts>
        <Button
          label="Go home"
          kind="white"
          onPress={() => router.replace('/dashboard')}
        />
        <Button
          label="See my tips"
          kind="ground"
          onPress={() => router.replace('/dashboard/tips' as never)}
        />
      </Acts>
    </Screen>
  );
}

/** How many times someone has come back to this screen: what is read again then names it. */
export function useVisits(onReturn?: () => void): number {
  const [visits, setVisits] = useState(0);
  const first = useRef(true);
  const latest = useRef(onReturn);
  useEffect(() => {
    latest.current = onReturn;
  });
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      setVisits((n) => n + 1);
      latest.current?.();
    }, []),
  );
  return visits;
}

/** Where an inner part leaves how to read itself again, for pulling the page down. */
export type ReadAgain = RefObject<(() => Promise<void>) | null>;
export function useReadAgain(placeRef: ReadAgain, read: () => Promise<void>) {
  useEffect(() => {
    placeRef.current = read;
  }, [placeRef, read]);
}
