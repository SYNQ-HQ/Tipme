import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  GivingOrganisationDetail,
  GivingOverview,
} from '@tipme/contracts';
import { useOwnerVerification } from '@/app/dashboard/giving/sections/use-verification';
import {
  useAnyGifts,
  useOnce,
  usePeople,
  useRouteWaits,
  useTakesGifts,
} from '@/components/dashboard-redesign/giving-reads';
import { usePanel } from '@/components/dashboard/use-panel';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import { overviewPath } from '@/lib/giving/dashboard-api';
import { readsOrganisationMoney } from '@/lib/giving/giving-settlement-view';
import { bankCardState } from '@/lib/giving/settlement-bank';
import { loadGivingPro } from '@/lib/giving/setup-api';
import { givingNotice, roleLine } from '@/lib/redesign-giving';
import { giftCount } from '@/lib/redesign-giving-given';
import { bankNote } from '@/lib/redesign-giving-money';
import { planNeeds } from '@/lib/redesign-giving-running';
import { Kept } from '~/earnings/stretch';
import { useColumns } from '~/pad/room';
import { Banners } from '~/shell/top';
import { HeroScreen } from '~/ui/hero-screen';
import { Icon } from '~/ui/icon';
import { Group, ListRow, Section } from '~/ui/list';
import { Money } from '~/ui/money';
import { Bone, Card, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import {
  BalanceBones,
  ButtonBones,
  PlaceActions,
  PlaceBalance,
  PlaceMark,
  PlaceName,
  PlaceUnknown,
  PlaceWaiting,
} from '~/ui/place-hero';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { useReturn } from '~/withdraw/parts';
import { seesBranches } from './branch-rule';
import { GiftRow } from './gift-row';
import { useLagosToday } from './lagos-day';
import { Invitation, useGivingHere, type InGiving } from './place';
import { sharePage } from './share';
import { barsOfGiven, stretchName, stretchOf } from './stretch';

const AT = '/dashboard/giving';
const WHITE = BRAND.white;
const LOADING = 'Loading the organisation’s balance';

/**
 * An organisation's Home (the board, batch 25): what is ready to withdraw, the month, the newest gifts. Someone
 * who may not see its money sees the gifts alone.
 */
export function GivingHome() {
  const { here, without, page, retry } = useGivingHere();
  if (here) return <Drawn key={here.organisation.id} {...here} />;
  const name = page?.roles?.organisations.find(
    ({ id }) => id === page.chosen,
  )?.name;
  if (without !== 'failed')
    return (
      <HeroScreen
        title="Home"
        mark={<PlaceMark icon="tips" />}
        hero={<PlaceWaiting name={name} label={LOADING} />}
        acts={<ButtonBones />}
        aside={null}
      >
        <Bones />
      </HeroScreen>
    );
  return (
    <HeroScreen
      title="Home"
      mark={<PlaceMark icon="tips" />}
      hero={<PlaceUnknown name={name} />}
    >
      <LoadFailed onRetry={retry} />
    </HeroScreen>
  );
}

function Drawn({ organisation, page, has, money }: InGiving) {
  const router = useRouter();
  const online = useOnline();
  const wide = useColumns();
  const { id, name, role, status } = organisation;
  const owner = role === 'owner';
  const pending = status === 'pending';
  const paused = status === 'suspended';
  const today = useLagosToday();
  const range = stretchOf('month', 0, today);
  const month = usePanel<GivingOverview>(overviewPath(id, range));
  // Coming back reads again what another page of it may have changed.
  const [visits, setVisits] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const reads = [{ reload: page.refresh }, ...(money ? [money] : []), month];
  useReturn(() => {
    setVisits((n) => n + 1);
    setNow(Date.now());
    reads.forEach((read) => void read.reload());
  });

  const { read } = page.bank;
  const bank = read.kind === 'ready' ? read.bank : undefined;
  const gifts = useAnyGifts(organisation);
  const none = pending || gifts === false;
  // Only those who set it up are told what stands in the way.
  const taking = useTakesGifts(
    organisation,
    bank?.nameCheck ?? 'none',
    has('details') &&
      status === 'verified' &&
      (gifts === false || bank === null || bank?.nameCheck === 'review'),
  );
  const people = usePeople(organisation, String(visits), has('people'));
  const routeWaits = useRouteWaits(
    organisation,
    String(visits),
    owner && status === 'verified',
  );
  const planWaits = useOnce(
    has('plan') ? `${id} ${organisation.plan} ${visits}` : null,
    () => loadGivingPro(id),
    planNeeds,
  );
  const notice = givingNotice({
    ...organisation,
    bank: status === 'verified' ? bank : undefined,
    gifts,
    taking,
  });

  const seesMoney = readsOrganisationMoney(role);
  const totals =
    money?.data?.scope === 'organisation' ? money.data.totals : null;
  const lost = seesMoney && money?.error && !totals;
  // Undefined until it is read; null where there is none for them to see.
  const ready = !seesMoney
    ? null
    : pending
      ? '0'
      : (totals?.pending.inAccountMinor ?? undefined);
  const worth = Boolean(ready && ready !== '0');
  const state = bankCardState(bank ?? null, now);
  const waits = bank ? bankNote(state, now) : null;
  // While one account is set up another may be ready: the sheet says.
  const stops = waits !== null && state.kind !== 'settingUp';
  const share = {
    label: 'Share page',
    onPress: () => void sharePage(organisation),
  };
  const print = { label: 'Print codes', href: `${AT}/codes/print` };
  const withdraw = {
    label: 'Withdraw',
    onPress: () => router.push(`${AT}/withdraw` as never),
    disabled: !online,
  };
  const goes =
    worth && money?.mayWithdraw && bank !== null && !stops && !paused;
  // Nobody can open the page of one TipMe hasn't checked, or has stopped.
  const [main, second] =
    pending || paused
      ? []
      : goes
        ? [withdraw, share]
        : has('codes')
          ? [share, print]
          : [share];
  const unread =
    ready === undefined || (status === 'verified' && read.kind === 'loading');
  const actions = main && (
    <PlaceActions>
      <Button full kind="onPurple" {...main} />
      {second && <Button full kind="onPurpleQuiet" {...second} />}
    </PlaceActions>
  );
  const mark = <PlaceMark icon="tips" name={name} src={page.logo} />;

  if (lost)
    return (
      <HeroScreen
        title={name}
        mark={mark}
        testID="giving"
        hero={<PlaceUnknown name={name} />}
      >
        <LoadFailed onRetry={money.reload} />
      </HeroScreen>
    );

  const newest = month.data?.recent.slice(0, 3) ?? [];
  const latest = !none && newest.length > 0 && (
    <Latest gifts={newest} branches={seesBranches(organisation)} />
  );
  // In a column of its own on an iPad: its room is kept while the month is being read.
  const aside =
    wide && (latest || (!none && !month.data && !month.error && <Coming />));
  const says = roleLine(role);
  const onTheWay = totals?.pending.inWithdrawalMinor ?? '0';
  const soon = totals?.pending.heldMinor ?? '0';
  // Saved is not sent: TipMe only looks once the owner sends it.
  const unsent =
    organisation.verification === 'not_started' ||
    organisation.verification === 'draft';
  const setup = [
    pending &&
      unsent &&
      (owner ? (
        <ListRow
          key="send"
          title="Send TipMe your details"
          small="We check them before you can take gifts"
          href={`${AT}/page/check`}
        />
      ) : (
        has('details') && (
          <ListRow
            key="owner"
            title="Only the owner can send TipMe your details."
            ink="quiet"
          />
        )
      )),
    notice === 'bank' && (
      <ListRow key="bank" title="Add your bank" href={`${AT}/page/bank`} />
    ),
    none && has('cats') && (
      <ListRow
        key="cats"
        title="Choose what people give to"
        href={`${AT}/page/purposes`}
      />
    ),
    none && !pending && has('codes') && (
      <ListRow key="codes" title="Print your codes" href={print.href} />
    ),
  ].filter(Boolean);
  const needs = [
    routeWaits && (
      <Needs
        key="route"
        title="How gifts reach you"
        href={`${AT}/page/reach`}
      />
    ),
    planWaits && <Needs key="plan" title="Plan" href={`${AT}/page/plan`} />,
  ].filter(Boolean);
  return (
    <HeroScreen
      title={name}
      reads={reads}
      mark={mark}
      testID="giving"
      hero={
        <>
          <PlaceName>{name}</PlaceName>
          {says && (
            <Txt kind="small" color={WHITE} style={styles.role}>
              {says}
            </Txt>
          )}
          {ready === undefined ? (
            <BalanceBones label={LOADING} />
          ) : (
            ready !== null && (
              <PlaceBalance
                testID="giving-balance"
                label="Ready to withdraw"
                minor={ready}
              />
            )
          )}
          {worth &&
            money?.mayWithdrawKnown &&
            !money.mayWithdraw &&
            !paused && (
              <Txt kind="small" color={WHITE}>
                {role === 'hq_admin'
                  ? 'Only the owner can withdraw. They can let you do it too.'
                  : 'Only the owner, and HQ admins they choose, can withdraw.'}
              </Txt>
            )}
          {waits && notice !== 'naming' && worth && (
            <Txt kind="small" color={WHITE}>
              {waits.title}
            </Txt>
          )}
        </>
      }
      acts={main && (unread && seesMoney ? <ButtonBones /> : actions)}
      aside={aside}
    >
      <Banners home />
      <Invitation />
      {notice === 'checking' && (
        <Said
          title="TipMe is checking your details"
          small="You can set everything up now. Gifts open once it’s done."
        />
      )}
      {notice === 'more' &&
        (owner ? (
          <OwnersMore organisation={organisation} />
        ) : (
          <Said
            title="TipMe needs one more thing"
            small="The owner can see what, and send it."
          />
        ))}
      {paused && (
        <Section>
          <ListRow
            title={`TipMe paused ${name}`}
            small="Your page doesn’t take gifts for now."
          />
          <ListRow
            title="Contact TipMe"
            ink="link"
            chev={false}
            href="/dashboard/help"
          />
        </Section>
      )}
      {notice === 'naming' && (
        <Said
          title="We’re checking your bank account’s name"
          small="Your page takes gifts once that’s done."
        />
      )}
      {notice === 'fresh' && (
        <Said
          icon="done"
          title="You can take gifts now"
          small="Share your page or print your codes."
        />
      )}
      {onTheWay !== '0' && (
        <Said
          title={`${formatNaira(onTheWay)} is on its way`}
          small="Usually within about 30 minutes"
        />
      )}
      {needs.length > 0 && <Section>{needs}</Section>}
      {setup.length > 0 && !paused && (
        <Section
          heading={pending && !unsent ? undefined : 'Get ready'}
          name={pending && !unsent ? 'While you wait' : undefined}
          testID="giving-setup"
        >
          {setup}
        </Section>
      )}
      {!none && (
        <Month month={month} name={stretchName('month', 0, range, today)} />
      )}
      {!wide && latest}
      {!pending && (
        <Section>
          {[
            soon !== '0' && (
              <ListRow
                key="soon"
                title="Newest gifts"
                small="Ready to withdraw soon"
                value={<Money minor={soon} />}
                strong
              />
            ),
            has('money') && (
              <ListRow key="so far" title="Money so far" href={`${AT}/money`} />
            ),
          ].filter(Boolean)}
        </Section>
      )}
      <Section>
        {[
          !pending && (
            <ListRow key="reports" title="Reports" href={`${AT}/reports`} />
          ),
          has('people') && (
            <ListRow
              key="people"
              title="People"
              value={people === null ? undefined : String(people)}
              href={`${AT}/people`}
            />
          ),
          has('log') && (
            <ListRow key="log" title="What changed" href={`${AT}/log`} />
          ),
        ].filter(Boolean)}
      </Section>
    </HeroScreen>
  );
}

/** Something of its own that needs them. */
function Needs({ title, href }: { title: string; href: string }) {
  const t = useTheme();
  return (
    <ListRow
      title={title}
      href={href}
      end={<Icon name="warn" color={t.bad} size={20} />}
      label={`${title}, needs your attention`}
    />
  );
}

/** Something to know, with nothing to press. */
function Said({
  icon = 'clock',
  title,
  small,
}: {
  icon?: 'clock' | 'done';
  title: string;
  small: string;
}) {
  const t = useTheme();
  return (
    <Section inset="icon">
      <ListRow
        before={
          <Icon
            name={icon}
            color={icon === 'done' ? t.good : t.cardQuiet}
            size={22}
          />
        }
        title={title}
        small={small}
      />
    </Section>
  );
}

/** Only the owner may read what TipMe asked for. */
function OwnersMore({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const { view } = useOwnerVerification(organisation, () => undefined);
  return (
    <Notice
      title="TipMe needs one more thing"
      body={view?.staffNote ?? undefined}
      action={{ label: 'Send it again', href: `${AT}/page/check` }}
    />
  );
}

/** This month. */
function Month({
  month: { data, error, reload },
  name,
}: {
  month: {
    data: GivingOverview | null;
    error: unknown;
    reload: () => Promise<void>;
  };
  name: string;
}) {
  const router = useRouter();
  const see = (path: string) => () => router.push(`${AT}${path}` as never);
  const { by, bars } = barsOfGiven('month', data?.trend ?? []);
  return (
    <Section heading="This month" onHeading={see('/given')} bare>
      {data ? (
        <Card>
          <Kept
            verb="Given"
            minor={data.totalMinor}
            line={`Given, ${giftCount(data.count).toLowerCase()}`}
            bars={data.count > 0 ? bars : null}
            period={by}
            name={name}
          />
        </Card>
      ) : error ? (
        <Notice
          body="This month didn’t load."
          action={{ label: 'Try again', onPress: () => void reload() }}
        />
      ) : (
        <Bone height={210} />
      )}
    </Section>
  );
}

/** The newest gifts of this month. */
function Latest({
  gifts,
  branches,
}: {
  gifts: GivingOverview['recent'];
  branches: boolean;
}) {
  const router = useRouter();
  return (
    <Section
      heading="Latest gifts"
      onHeading={() => router.navigate(`${AT}/gifts` as never)}
      inset="face"
    >
      {gifts.map((gift) => (
        <GiftRow key={gift.id} gift={gift} branches={branches} />
      ))}
    </Section>
  );
}

const Coming = () => (
  <Group>
    <RowBones rows={3} faces label="Loading the latest gifts" />
  </Group>
);
const Bones = () => (
  <View style={styles.waiting}>
    <Bone height={210} />
    <Group>
      <RowBones rows={3} faces label="Loading your organisation" />
    </Group>
  </View>
);

const styles = StyleSheet.create({
  role: { marginTop: -12, marginBottom: 12 },
  waiting: { gap: 26 },
});
