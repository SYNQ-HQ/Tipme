import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  useAmountsHidden,
  writeAmountsHidden,
} from '@/components/dashboard-poster/hidden-amount';
import { useOnline } from '@/components/use-online';
import { useOwnPageOffer } from '@/components/business/own-page-card';
import { formatNaira } from '@/lib/demo-amount';
import { weekFewerLine } from '@/lib/poster-business';
import { tipCountWord } from '@/lib/poster-tips';
import { shareLink } from '~/giving/share';
import { WEB_ORIGIN } from '~/native/config';
import { CountingMoney } from '~/home/counting';
import { Banners } from '~/shell/top';
import { Logo } from '~/ui/avatar';
import { HeroScreen } from '~/ui/hero-screen';
import { Icon } from '~/ui/icon';
import { Group, ListRow, Section } from '~/ui/list';
import { Money, Sentence } from '~/ui/money';
import { Bone, Face, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button, IconButton, Pair } from '~/ui/press';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { useReturn } from '~/withdraw/parts';
import { freeWords, useVerifiedMoment } from './moments';
import { CustomerNote } from './note-card';
import { useBusinessHere, type InBusiness } from './place';
import { nairaOf, notesOf, placesOf, type WeekRead } from './use-week';

const AT = '/dashboard/business';
const WHITE = BRAND.white;
const FACE = 40;

/**
 * A business's Home (the board, batch 24): what is ready to withdraw, the week, who is on shift, the newest
 * thing a customer said. A manager sees their place without its money.
 */
export function BusinessHome() {
  const { here, without, page, retry } = useBusinessHere();
  if (here) return <Drawn key={here.business.id} {...here} />;
  const name = page?.current?.name;
  if (without !== 'failed')
    return (
      <HeroScreen title="Home" mark={<Mark />} hero={<Waiting name={name} />}>
        <Bones />
      </HeroScreen>
    );
  return (
    <HeroScreen title="Home" mark={<Mark />} hero={<Unknown name={name} />}>
      <LoadFailed onRetry={retry} />
    </HeroScreen>
  );
}

function Drawn(here: InBusiness) {
  const { business, page, owner, money, week, staff, invitations, plan } = here;
  const t = useTheme();
  const router = useRouter();
  const online = useOnline();
  const go = (path: string) => router.push(`${AT}${path}` as never);
  const celebrate = useVerifiedMoment(business, page.signup);
  // Money can move, and the team change, in a sheet or another tab while this stays where it is.
  const reads = [
    { reload: async () => money?.load() },
    { reload: async () => here.reloadTeam() },
    week,
  ];
  useReturn(() => reads.forEach((read) => void read.reload()));

  const open = business.status === 'verified';
  const pending = business.status === 'pending';
  const suspended = business.status === 'suspended';
  const loaded = owner && page.sharesOn ? money?.loaded : undefined;
  // Undefined until it is read; null where there is none for them to see.
  const balance =
    !owner || !page.sharesOn || loaded?.kind === 'off'
      ? null
      : loaded?.kind === 'ready'
        ? loaded.balance
        : undefined;
  const canWithdraw = money?.state.canWithdraw ?? false;
  const steps = money?.payoutSteps ?? null;
  const shown = balance
    ? canWithdraw
      ? money!.state.withdrawableMinor.toString()
      : balance.balanceMinor
    : null;
  const empty = staff.members?.length === 0;
  const alone = empty && (invitations.rows?.length ?? 0) === 0;
  const free = freeWords(business, staff.members?.length ?? null, plan);

  const invite = { label: 'Invite your team', href: `${AT}/invite` };
  const print = { label: 'Print codes', href: `${AT}/codes/print` };
  const share = {
    label: 'Share link',
    onPress: () =>
      void shareLink(`${WEB_ORIGIN}/b/${business.slug}`, business.name),
  };
  const withdraw = {
    label: 'Withdraw',
    onPress: () => go('/withdraw'),
    disabled: !online,
  };
  const worth = shown !== null && BigInt(shown) > 0n;
  const [main, second] = suspended
    ? []
    : pending
      ? [invite]
      : alone && !worth
        ? [invite, print]
        : worth
          ? [withdraw, share]
          : [share, print];
  const actions = main && (
    <Pair style={styles.actions}>
      <Button full kind="onPurple" {...main} />
      {second && <Button full kind="onPurpleQuiet" {...second} />}
    </Pair>
  );
  const mark = <Mark name={business.name} src={page.logo} />;

  if (loaded?.kind === 'failed')
    return (
      <HeroScreen
        title={business.name}
        mark={mark}
        testID="business"
        hero={<Unknown name={business.name} />}
      >
        <LoadFailed onRetry={async () => money?.load()} />
      </HeroScreen>
    );

  const setup = [
    steps && (
      <ListRow key="bank" title="Add your bank" href={`${AT}/withdraw`} />
    ),
    alone && <ListRow key="team" title={invite.label} href={invite.href} />,
    alone && open && (
      <ListRow key="codes" title="Print your codes" href={print.href} />
    ),
  ].filter(Boolean);
  const onShift = open
    ? (staff.members?.filter((person) => person.onShift) ?? null)
    : [];
  const suggested = staff.shares?.filter(
    (row) => row.state === 'pending' && row.proposedBy === 'member',
  );
  const onTheWay = BigInt(balance?.onTheWayMinor ?? 0);
  const heldBack = BigInt(balance?.heldBackMinor ?? 0);
  const [note] = (week.read && notesOf(business, week.read)) ?? [];
  // Why nothing can go; the steps say what to do about an account or a bank.
  const why =
    balance && !canWithdraw && !steps && !suspended && worth
      ? money!.state.notice.body
      : null;
  return (
    <HeroScreen
      title={business.name}
      reads={reads}
      mark={mark}
      testID="business"
      hero={
        <>
          <Name>{business.name}</Name>
          {balance === undefined ? (
            <BalanceBones />
          ) : balance ? (
            <Balance
              label={canWithdraw || !worth ? 'Ready to withdraw' : 'Balance'}
              minor={shown!}
            />
          ) : null}
          {why && (
            <Txt kind="small" color={WHITE}>
              <Sentence text={why} />
            </Txt>
          )}
          {balance === undefined ? <ButtonBones /> : actions}
        </>
      }
    >
      <Banners home />
      {pending && (
        <Section inset="icon">
          <ListRow
            before={<Icon name="clock" color={t.cardQuiet} size={22} />}
            title="TipMe is checking your details"
            small="Usually within a day. Your codes work once it’s done."
          />
        </Section>
      )}
      {suspended && (
        <Section>
          {[
            <ListRow
              key="why"
              title="TipMe paused this business"
              small={`${business.suspendedReason ? `${business.suspendedReason} ` : ''}${
                owner && page.sharesOn
                  ? 'Your pages don’t take tips, and withdrawals and bank changes wait for now.'
                  : 'Your pages don’t take tips for now.'
              }`}
            />,
            <ListRow
              key="ask"
              title="Contact TipMe"
              ink="link"
              chev={false}
              href="/dashboard/help"
            />,
          ]}
        </Section>
      )}
      {celebrate && (
        <Notice
          icon="done"
          quiet
          title={`${business.name} is live`}
          body="Print your code and invite your staff."
          action={{ label: 'Print codes', href: print.href }}
        />
      )}
      {free && (
        <Section testID="business-free">
          {[
            <ListRow key="told" title={free.title} small={free.body} />,
            owner && business.freeLimits?.overLimit && (
              <ListRow
                key="choose"
                title={
                  free.kind === 'grace'
                    ? 'Choose who stays on'
                    : 'Choose who takes tips'
                }
                ink="link"
                href={`${AT}/free`}
              />
            ),
            owner && (
              <ListRow
                key="plan"
                title="See your plan"
                ink="link"
                href={`${AT}/details/plan`}
              />
            ),
          ].filter(Boolean)}
        </Section>
      )}
      {(suggested?.length ?? 0) > 0 && (
        <Section inset="face">
          {suggested!.map((row) => (
            <ListRow
              key={row.memberId}
              before={<Face name={row.shownName} size={FACE} />}
              title={`${row.shownName} suggests keeping ${100 - (row.businessPercent ?? 0)}%`}
              label={`${row.shownName} suggests keeping ${100 - (row.businessPercent ?? 0)}%`}
              href={`${AT}/team/share`}
            />
          ))}
        </Section>
      )}
      {setup.length > 0 && !suspended && (
        <Section
          heading={pending ? undefined : 'Get ready'}
          name={pending ? 'While you wait' : undefined}
          testID="business-setup"
        >
          {setup}
        </Section>
      )}
      {open && !(alone && !worth) && (
        <Section heading="This week" onHeading={() => go('/week')} bare>
          <WeekCard here={here} />
        </Section>
      )}
      {open && !empty && (
        <Section
          heading="On shift"
          onHeading={() => go('/team')}
          inset="face"
          bare={!onShift && staff.members !== undefined}
        >
          {onShift && onShift.length > 0 ? (
            onShift.map((person) => (
              <ListRow
                key={person.memberId}
                before={<Face name={person.shownName} size={FACE} />}
                title={person.shownName}
                small={here.placeName(person.locationId)}
                label={`${person.shownName}, ${here.placeName(person.locationId)}`}
                href={`${AT}/team/${person.memberId}`}
              />
            ))
          ) : staff.members === null ? (
            <Notice
              body="Your team didn’t load."
              action={{ label: 'Try again', onPress: staff.reload }}
            />
          ) : staff.members === undefined ? (
            <RowBones rows={2} faces label="Loading your team" />
          ) : (
            <ListRow title="Nobody is on shift" ink="quiet" />
          )}
        </Section>
      )}
      {note && (
        <Section
          heading="From customers"
          onHeading={() => go('/customers')}
          bare
        >
          <CustomerNote note={note} lines={4} />
        </Section>
      )}
      {(onTheWay > 0n || heldBack > 0n) && (
        <Section>
          {[
            onTheWay > 0n && (
              <ListRow
                key="in"
                title="Shares on the way in"
                small="From tips that haven’t cleared yet"
                value={<Money minor={onTheWay} />}
                strong
              />
            ),
            heldBack > 0n && (
              <ListRow
                key="back"
                title="Held back"
                small="A tip was refunded after you withdrew its share. It comes out of your next shares."
                value={<Money minor={heldBack} />}
                strong
              />
            ),
          ].filter(Boolean)}
        </Section>
      )}
      {page.accountOnly && <OwnPage />}
    </HeroScreen>
  );
}

/** What the team was given this week, or how many tips where the amount isn't theirs to see. */
function WeekCard({ here: { business, week } }: { here: InBusiness }) {
  const t = useTheme();
  if (week.read === undefined) return <Bone height={92} />;
  if (week.read === null)
    return (
      <Notice
        body="This week didn’t load."
        action={{ label: 'Try again', onPress: () => void week.reload() }}
      />
    );
  return (
    <View style={[styles.card, { backgroundColor: t.card }]}>
      <Given business={business} read={week.read} />
    </View>
  );
}

/** A week in two lines; the same on Home and on the week's own page. */
export function Given({
  business,
  read,
}: {
  business: InBusiness['business'];
  read: WeekRead;
}) {
  const t = useTheme();
  const { total, fewer } = placesOf(business, read);
  const naira = nairaOf(read.money?.total);
  const few = total === 0 && fewer > 0;
  const tips = few ? 'fewer than 3 tips' : `${total} ${tipCountWord(total)}`;
  return (
    <View accessible>
      <Txt kind="figure" color={t.cardInk}>
        {naira ? (
          <Money minor={naira} />
        ) : (
          `${tips[0]!.toUpperCase()}${tips.slice(1)}`
        )}
      </Txt>
      <Txt kind="small" color={t.cardQuiet}>
        {`Given to your team${naira ? `, ${tips}` : ''}${
          total > 0 && fewer > 0 ? `. ${weekFewerLine(fewer)}` : ''
        }`}
      </Txt>
    </View>
  );
}

/** A login with only a business is offered a page of its own; "Not now" hides it for 90 days. */
function OwnPage() {
  const { hidden, notNow } = useOwnPageOffer();
  if (hidden) return null;
  return (
    <Section>
      <ListRow
        title="Want tips yourself?"
        small="Turn on your own page with this same sign-in."
      />
      <ListRow
        title="Turn on your page"
        ink="link"
        chev={false}
        href="/dashboard/settings/own-page"
      />
      <ListRow title="Not now" ink="link" onPress={notNow} />
    </Section>
  );
}

const Mark = ({
  name = '',
  src = null,
}: {
  name?: string;
  src?: string | null;
}) => (
  <Logo
    name={name}
    src={src}
    size={36}
    letter={
      <View style={styles.mark}>
        <Icon name="shop" color={BRAND.purple} size={19} />
      </View>
    }
  />
);
const Name = ({ children }: { children: ReactNode }) => (
  <Txt
    kind="strong"
    color={WHITE}
    accessibilityRole="header"
    style={styles.name}
  >
    {children}
  </Txt>
);

function Balance({ label, minor }: { label: string; minor: string }) {
  const hidden = useAmountsHidden();
  return (
    <>
      <Txt color={WHITE}>{label}</Txt>
      <View style={styles.line}>
        <Txt
          testID="business-balance"
          kind="balance"
          color={WHITE}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.5}
          accessibilityLabel={hidden ? 'Amount hidden' : formatNaira(minor)}
          style={styles.balance}
        >
          <CountingMoney minor={minor} />
        </Txt>
        <IconButton
          plain
          icon={hidden ? 'eyeOff' : 'eye'}
          label="Hide amounts"
          color={WHITE}
          selected={hidden}
          onPress={() => writeAmountsHidden(!hidden)}
        />
      </View>
    </>
  );
}
const Unknown = ({ name }: { name?: string }) => (
  <>
    {name && <Name>{name}</Name>}
    <Txt color={WHITE}>Ready to withdraw</Txt>
    <Txt
      kind="balance"
      color={WHITE}
      accessibilityLabel="Not loaded"
      style={styles.balance}
    >
      —
    </Txt>
  </>
);
const BalanceBones = () => (
  <View
    accessible
    accessibilityLabel="Loading the business’s balance"
    style={styles.bones}
  >
    <Bone height={16} width={130} on="purple" />
    <Bone height={46} width={220} on="purple" />
  </View>
);
const ButtonBones = () => (
  <Pair style={styles.actions}>
    <Bone height={50} on="purple" round />
    <Bone height={50} on="purple" round />
  </Pair>
);
const Waiting = ({ name }: { name?: string }) => (
  <>
    {name && <Name>{name}</Name>}
    <BalanceBones />
    <ButtonBones />
  </>
);
const Bones = () => (
  <View style={styles.waiting}>
    <Bone height={92} />
    <Group>
      <RowBones rows={3} faces label="Loading your business" />
    </Group>
  </View>
);

const styles = StyleSheet.create({
  // Beside the mark in the bar, as the drawing has it.
  name: { marginTop: -42, marginBottom: 12, marginRight: 56 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  balance: { flexShrink: 1, letterSpacing: -0.96 },
  actions: { marginTop: 16 },
  bones: { gap: 10 },
  waiting: { gap: 26 },
  card: { padding: 16, borderRadius: RADIUS.card, borderCurve: 'continuous' },
  mark: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND.white,
  },
});
