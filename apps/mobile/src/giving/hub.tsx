import { useRouter } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  GivingOverview,
  MyGivingRoles,
  OrganisationSettlement,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { useJoinInvitation } from '@/app/dashboard/giving/use-join-invitation';
import {
  useAnyGifts,
  useOnce,
  usePeople,
  useRouteWaits,
  useShowing,
  useTakesGifts,
} from '@/components/dashboard-redesign/giving-reads';
import { usePanel } from '@/components/dashboard/use-panel';
import { overviewPath } from '@/lib/giving/dashboard-api';
import { lagosToday, periodRange } from '@/lib/giving/dashboard-period';
import { settlementPath } from '@/lib/giving/giving-settlement-api';
import { readsOrganisationMoney } from '@/lib/giving/giving-settlement-view';
import { loadGivingPro } from '@/lib/giving/setup-api';
import { dateTimeOf } from '@/lib/lagos-time';
import {
  givingHubLines,
  givingNotice,
  givingPartsFor,
  roleLine,
  type GivingPart,
} from '@/lib/redesign-giving';
import { planNeeds } from '@/lib/redesign-giving-running';
import { Logo } from '~/ui/avatar';
import { Heart } from '~/ui/heart';
import { Icon } from '~/ui/icon';
import { Money } from '~/ui/money';
import {
  Bones,
  Card,
  Dot,
  LoadFailed,
  Panel,
  Problem,
  Row,
  Tag,
} from '~/ui/parts';
import { Button, IconButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { seesBranches } from './branch-rule';
import { GiftLine, GiftSheet, useOpenGift } from './gift';
import { GivingNotices } from './notices';
import {
  Failed,
  Loading,
  Lost,
  stateOf,
  useOffer,
  useOwnPage,
  useReadAgain,
  useVisits,
  type Opened,
  type ReadAgain,
} from './page';
import { Acts, Big, SheetActs, Soft } from './parts';
import { placeOf, REGISTER } from './places';
import { sharePage } from './share';

/** Giving, for the people who run an organisation: what came in, and how each part of it stands. */
export function GivingHub({
  org,
  gift,
}: {
  org: string | undefined;
  gift?: string;
}) {
  const page = useOwnPage(org);
  const join = useJoinInvitation((id) => page.readRoles(id));
  useOffer(page);
  const state = stateOf(page, join.code !== null || join.line.text !== '');
  const invitation = <Invitation join={join} alone={state === 'join'} />;
  if (state === 'lost') return <Lost />;
  if (state === 'join') return <Screen title="Giving">{invitation}</Screen>;
  if (state === 'none') return <None />;
  if (state === 'failed') return <Failed page={page} />;
  const organisation = page.detail;
  if (!organisation) return <Loading />;
  return (
    <Home
      key={organisation.id}
      page={page}
      organisation={organisation}
      invitation={invitation}
      gift={gift}
    />
  );
}

function None() {
  const t = useTheme();
  return (
    <Screen testID="giving-none">
      <Card style={styles.none}>
        <Heart mood="glad" />
        <Txt kind="title" color={t.cardInk} center accessibilityRole="header">
          Take gifts for your organisation
        </Txt>
        <Txt color={t.cardQuiet} center>
          For churches, mosques, charities and other groups. People give with a
          link or a code.
        </Txt>
        <Acts middle>
          <Button label="Add your organisation" kind="white" href={REGISTER} />
        </Acts>
      </Card>
    </Screen>
  );
}

const JOIN = GIVING_COPY.setup.join;

/** Accept or decline an invitation's link with this account. The link doesn't say whose it is. */
function Invitation({
  join: { code, busy, line, answer },
  alone,
}: {
  join: ReturnType<typeof useJoinInvitation>;
  /** Nothing else to show: this is the page. */
  alone: boolean;
}) {
  const t = useTheme();
  if (!code)
    return line.text ? (
      <Panel>
        <Txt
          color={t.sheetInk}
          accessibilityLiveRegion={
            line.tone === 'error' ? 'assertive' : 'polite'
          }
        >
          {line.text}
        </Txt>
        {alone && (
          <Acts>
            <Button label="Go home" kind="quiet" href="/dashboard" />
          </Acts>
        )}
      </Panel>
    ) : null;
  return (
    <Panel title={JOIN.title} testID="giving-invitation">
      <Soft>{JOIN.body}</Soft>
      <Problem>{line.text}</Problem>
      <SheetActs>
        <Button
          label={JOIN.accept}
          kind="purple"
          full
          disabled={busy}
          onPress={() => void answer(true)}
        />
        <Button
          label={JOIN.decline}
          kind="quiet"
          full
          disabled={busy}
          onPress={() => void answer(false)}
        />
      </SheetActs>
    </Panel>
  );
}

/** The last answer, while it is read again. */
function useKept<T>(value: T | null): T | null {
  const [kept, setKept] = useState(value);
  if (value !== null && value !== kept) setKept(value);
  return value ?? kept;
}

function Home({
  page,
  organisation,
  invitation,
  gift: asked,
}: Opened & { invitation: ReactNode; gift?: string }) {
  const t = useTheme();
  const router = useRouter();
  const { id, name, role, status } = organisation;
  const { bank } = page;
  const visits = String(useVisits(() => void page.refresh()));
  const parts = givingPartsFor(role);
  const has = (which: GivingPart) => parts.some((part) => part.id === which);
  const gift = useOpenGift(asked);
  const [switching, setSwitching] = useState(false);
  const month = useRef<(() => Promise<void>) | null>(null);

  const ownBank = bank.read.kind === 'ready' ? bank.read.bank : undefined;
  const gifts = useAnyGifts(organisation);
  /** Nobody has given yet, or can. */
  const none = status === 'pending' || gifts === false;
  // Only those who set it up are told what stands in the way.
  const taking = useTakesGifts(
    organisation,
    ownBank?.nameCheck ?? 'none',
    has('details') &&
      status === 'verified' &&
      (gifts === false || ownBank === null || ownBank?.nameCheck === 'review'),
  );
  // The list's own lines, and the steps before gifts: read again on the way back to it.
  const showing = useKept(useShowing(organisation, visits, has('cats')));
  const people = useKept(usePeople(organisation, visits, has('people')));
  // Its own account with our payment partner may need the owner before gifts can be taken.
  const routeWaits = useKept(
    useRouteWaits(
      organisation,
      visits,
      role === 'owner' && status === 'verified',
    ),
  );
  const needs = useKept(
    useOnce(
      has('plan') ? `${id} ${organisation.plan} ${visits}` : null,
      () => loadGivingPro(id),
      planNeeds,
    ),
  );
  const notice = givingNotice({
    ...organisation,
    bank: status === 'verified' ? ownBank : undefined,
    gifts,
    taking,
  });
  const lines: Record<GivingPart, ReactNode> = givingHubLines({
    ...organisation,
    showing,
    people,
    gifts: none ? false : gifts,
  });
  const waits = (which: GivingPart) =>
    (which === 'money' && notice === 'bank') ||
    (which === 'plan' && needs) ||
    (which === 'details' && (notice === 'more' || routeWaits));
  const several = (page.roles?.organisations.length ?? 0) > 1;
  const says = roleLine(role);

  return (
    <Screen
      testID="giving"
      reads={[
        { reload: page.refresh },
        { reload: async () => month.current?.() },
      ]}
      top={
        <View style={styles.top}>
          <Logo name={name} src={page.logo} size={52} onGround />
          <View style={styles.name}>
            <Txt kind="lead" color={t.ink} accessibilityRole="header">
              {name}
            </Txt>
            {says && (
              <Txt kind="small" color={t.ink}>
                {says}
              </Txt>
            )}
            {status !== 'verified' && (
              <View style={styles.tag}>
                <Tag tone={status === 'pending' ? 'wait' : 'bad'}>
                  {status === 'pending'
                    ? 'Not verified yet'
                    : 'Paused by TipMe'}
                </Tag>
              </View>
            )}
          </View>
          {several && (
            <Button
              label="Switch"
              kind="ground"
              small
              hint="Another of your organisations"
              onPress={() => setSwitching(true)}
            />
          )}
          <IconButton
            icon="out"
            label="See your giving page"
            href={organisation.links.page}
          />
        </View>
      }
    >
      {invitation}
      <GivingNotices
        notice={notice}
        organisation={organisation}
        showing={showing}
        taking={taking}
        onShare={() => void sharePage(organisation)}
      />
      {!none && (
        <Glance
          organisation={organisation}
          onGift={gift.show}
          readAgain={month}
        />
      )}
      <Panel style={styles.list}>
        {parts
          // The card above the list is the way to it.
          .filter((part) => part.id !== 'given')
          .map(({ id: which, title }, i) => (
            <Row
              key={which}
              on="sheet"
              first={i === 0}
              title={title}
              small={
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
              after={
                waits(which) ? (
                  <Dot label="Needs your attention" color={t.sheetLink} />
                ) : null
              }
              href={placeOf(id, which)}
            />
          ))}
      </Panel>
      <GiftSheet organisation={organisation} gift={gift} />
      <Organisations
        open={switching}
        here={id}
        all={page.roles?.organisations ?? []}
        onClose={() => setSwitching(false)}
        onChoose={(next) => {
          setSwitching(false);
          if (next === id) return;
          page.choose(next);
          router.setParams({ org: next });
        }}
      />
    </Screen>
  );
}

/** This month and the newest gift, first. */
function Glance({
  organisation,
  onGift,
  readAgain,
}: {
  organisation: Opened['organisation'];
  onGift: (giftId: string) => void;
  /** Pulling the page down reads this too. */
  readAgain: ReadAgain;
}) {
  const t = useTheme();
  const [month] = useState(() => periodRange('month', lagosToday()));
  const { data, error, reload } = usePanel<GivingOverview>(
    overviewPath(organisation.id, month),
  );
  useReadAgain(readAgain, reload);
  if (!data)
    return error ? (
      <LoadFailed onRetry={reload} />
    ) : (
      <Card>
        <Bones heights={[24, 54]} label="Loading what was given" />
      </Card>
    );
  const [newest] = data.recent;
  return (
    <Card
      title="Given this month"
      link={{ label: 'See more', href: placeOf(organisation.id, 'given') }}
    >
      <Big>
        <Money minor={data.totalMinor} />
      </Big>
      <Txt kind="small" color={t.cardQuiet} style={styles.under}>
        {data.count === 0
          ? 'No gifts this month'
          : `${data.count.toLocaleString('en-NG')} ${data.count === 1 ? 'gift' : 'gifts'}`}
      </Txt>
      {newest && (
        <GiftLine
          gift={newest}
          when={dateTimeOf(newest.createdAt)}
          branches={seesBranches(organisation)}
          onOpen={onGift}
        />
      )}
    </Card>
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
  open,
  here,
  all,
  onClose,
  onChoose,
}: {
  open: boolean;
  here: string;
  all: MyGivingRoles['organisations'];
  onClose: () => void;
  onChoose: (id: string) => void;
}) {
  const t = useTheme();
  return (
    <Sheet open={open} title="Your organisations" onClose={onClose}>
      {all.map(({ id, name, role }, i) => (
        <Row
          key={id}
          on="sheet"
          first={i === 0}
          before={<Logo name={name} src={null} size={40} />}
          title={name}
          small={roleLine(role) ?? 'You own it'}
          label={`${name}. ${roleLine(role) ?? 'You own it'}${id === here ? '. Open now' : ''}`}
          chev={false}
          end={
            id === here ? (
              <Icon name="check" color={t.sheetInk} size={18} />
            ) : undefined
          }
          onPress={() => onChoose(id)}
        />
      ))}
      <SheetActs>
        <Button
          label="Add another"
          kind="quiet"
          full
          href={REGISTER}
          onPress={onClose}
        />
      </SheetActs>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1, minWidth: 0, gap: 2 },
  tag: { alignSelf: 'flex-start', marginTop: 2 },
  none: { alignItems: 'center', gap: 8 },
  under: { marginTop: 2, marginBottom: 8 },
  list: { paddingVertical: 8 },
});
