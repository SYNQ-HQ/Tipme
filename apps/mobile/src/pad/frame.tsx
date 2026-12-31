import { usePathname, useRouter, useSegments } from 'expo-router';
import {
  useCallback,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { useAccount } from '@/components/account/account-context';
import { maskEmail } from '@/components/account/use-email-code';
import {
  useAmountsHidden,
  writeAmountsHidden,
} from '@/components/dashboard-poster/hidden-amount';
import { useDeveloperOpen } from '@/lib/developers/use-developer-open';
import { go } from '~/native/go';
import { useShell } from '~/shell/session';
import { Logo } from '~/ui/avatar';
import type { IconName } from '~/ui/icon';
import { Face, Photo } from '~/ui/parts';
import { own, placeAt, run, tabOf, type Place, type Places } from './places';
import { useMenuBar } from './menu-bar';
import { Framing, MARK } from './framing';
import type { Who } from './framing-props';
import { isPad, sidebar, useRoom, useSidebar } from './room';

const CAMPAIGNS = '/dashboard/campaigns';
const PRINT = '/dashboard/qr/print';
/** The first page of someone's place. */
const FIRST = /^\/dashboard(\/business|\/giving)?$/;

/**
 * What stands around a set of places where there is room (the board, batches 27 to 29 and 39 to 41): on an iPad a
 * sidebar or a bar at the top, on Android a strip at the side, and in a narrow window nothing. The pages are the same ones all the while, so a window can change its size
 * with one open. An iPhone has only the pages.
 */
export function Frame(props: ComponentProps<typeof OnPad>) {
  return isPad() ? <OnPad {...props} /> : props.children;
}

function OnPad({
  places,
  who,
  account = false,
  bell = false,
  leads = false,
  children,
}: {
  places: Places;
  who: Who;
  /** The account is what is open, not one of the places. */
  account?: boolean;
  /** These are the person's own places: what happened is behind a bell on Home. */
  bell?: boolean;
  /** Each place has a frame of its own: this one is left for it. */
  leads?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const { needsFix } = useShell();
  const room = useRoom();
  const side = useSidebar();
  // A sheet over the places has an address too: what is under it stays the one that is open.
  const path = usePathname();
  const tab = tabOf(useSegments());
  const [{ last, from }, setLast] = useState(() =>
    placeAt(places, path)
      ? { last: path, from: tab }
      : { last: places.main[0]?.href ?? path, from: null },
  );
  if ((last !== path || from !== tab) && placeAt(places, path))
    setLast({ last: path, from: tab });
  const at = account ? null : placeAt(places, last, from);

  const onPlace = useCallback(
    (place: Place) => {
      sidebar.leave();
      if (leads) {
        go(router, place.href, 'push');
        return;
      }
      // The first page of its tab, and then the page over it: a window made narrow has a way back.
      router.dismissTo(place.tab as never);
      if (!isFirst(place)) router.push(place.href as never);
    },
    [router, leads],
  );
  const onAccount = useCallback(() => {
    sidebar.leave();
    if (!account) router.push('/dashboard/more' as never);
  }, [router, account]);

  const hidden = useAmountsHidden();
  const campaigns = places.more.find((one) => one.href === CAMPAIGNS);
  const print = places.more.find((one) => one.href === PRINT);
  useMenuBar([
    {
      id: 'account',
      title: 'Account',
      part: 'settings',
      key: ',',
      run: onAccount,
    },
    ...(campaigns
      ? [
          {
            id: 'campaign',
            title: 'New campaign',
            part: 'file' as const,
            key: 'n',
            run: () => {
              onPlace(campaigns);
              router.push(`${CAMPAIGNS}/new` as never);
            },
          },
        ]
      : []),
    ...(print
      ? [
          {
            id: 'print',
            title: 'Print your code',
            part: 'file' as const,
            key: 'p',
            run: () => onPlace(print),
          },
        ]
      : []),
    ...(places.find
      ? [
          {
            id: 'find',
            title: 'Search',
            part: 'edit' as const,
            key: 'f',
            run: () => places.find && onPlace(places.find),
          },
        ]
      : []),
    ...places.main.slice(0, 9).map((place, i) => ({
      id: place.href,
      title: place.label,
      part: 'places' as const,
      key: String(i + 1),
      run: () => onPlace(place),
    })),
    {
      id: 'amounts',
      title: hidden ? 'Show amounts' : 'Hide amounts',
      part: 'view',
      run: () => writeAmountsHidden(!hidden),
    },
    {
      id: 'sidebar',
      title: side ? 'Hide sidebar' : 'Show sidebar',
      part: 'view',
      // A narrow window has no room for one.
      off: room === 'phone',
      run: () => sidebar.toggle(room),
    },
  ]);

  return (
    <Framing
      places={places}
      at={at}
      who={who}
      needsFix={needsFix}
      onPlace={onPlace}
      onAccount={onAccount}
      first={!account && FIRST.test(last)}
      bell={bell}
      path={path}
    >
      {children}
    </Framing>
  );
}
/** Whether a place is where its tab begins. */
const isFirst = ({ tab, href }: Place) =>
  tab.replace(/\/\([^)]*\)/g, '') === href;

/** The places of a business or an organisation, with its picture and name: the account is behind them. */
export function PlaceFrame({
  places,
  name = '',
  small,
  icon,
  src,
  children,
}: {
  places: Places;
  /** None until it is read. */
  name?: string;
  small: string;
  icon: IconName;
  src: string | null;
  children: ReactNode;
}) {
  const mark = (
    <Logo
      name={name}
      src={src}
      size={MARK}
      letter={<Face icon={icon} size={MARK} />}
    />
  );
  return (
    <Frame places={places} who={{ name, small, mark }}>
      {children}
    </Frame>
  );
}

/** The person's own places, with their photo and name; `account` when what is open is the account itself. */
export function OwnFrame({
  account,
  children,
}: {
  account?: boolean;
  children: ReactNode;
}) {
  const { profile } = useShell();
  const developers = useDeveloperOpen();
  const places = useMemo(() => own(developers), [developers]);
  if (!profile) return account ? <NoPage>{children}</NoPage> : children;
  return (
    <Frame
      places={places}
      account={account}
      bell
      who={{
        name: profile.displayName,
        small: `@${profile.handle}`,
        mark: (
          <Photo
            who={{
              name: profile.displayName,
              avatarPath: profile.avatarPath ?? null,
            }}
            size={MARK}
          />
        ),
      }}
    >
      {children}
    </Frame>
  );
}

/** The account of a login with no page: beside it, what the person runs. */
function NoPage({ children }: { children: ReactNode }) {
  const { hats } = useShell();
  const { account } = useAccount();
  const places = useMemo(() => run(hats), [hats]);
  return (
    <Frame
      places={places}
      account
      leads
      who={{
        name: account?.email ? maskEmail(account.email) : '',
        small: 'Your account',
        mark: <Face icon="person" size={MARK} />,
      }}
    >
      {children}
    </Frame>
  );
}
