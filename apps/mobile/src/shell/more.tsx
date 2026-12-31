import { useGlobalSearchParams } from 'expo-router';
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ComponentRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import type { CampaignList, RecoveryEmailStatus } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { useAccount } from '@/components/account/account-context';
import { maskEmail } from '@/components/account/use-email-code';
import { usePanel } from '@/components/dashboard/use-panel';
import { REFERRALS, WHATS_NEW } from '@/lib/dashboard-nav';
import { currentHat, hatHref, type Hat } from '@/lib/hats';
import { campaignsLine } from '@/lib/redesign-campaigns';
import { LIST } from '~/campaigns/parts';
import { useChanged, useOpenRow } from '~/pad/beside';
import { usePad } from '~/pad/room';
import {
  planLine,
  planNeeds,
  useBankLine,
  usePlanLive,
} from '~/settings/lines';
import { Moves } from '~/settings/moves';
import { Ask } from '~/ui/ask';
import { Logo } from '~/ui/avatar';
import { Icon, type IconName } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { Dot, Face, Notice, Photo } from '~/ui/parts';
import { TextButton } from '~/ui/press';
import { Screen, type Reads } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { useReturn } from '~/withdraw/parts';
import { keyOf, logoOf } from './places';
import { useShell } from './session';
import { rowOf } from './more-rows';
import { standing } from './standing';
import { LookRow } from './look-row';

const FACE = 36;
const MORE = '/dashboard/more';
const SETTINGS = '/dashboard/settings';
const WORK = '/dashboard/work';

/**
 * The account, behind the photo on Home (the board, batches 20 and 22): the places this sign-in runs, what is
 * set, and the way out. A login with no page has it as its first page, without what belongs to a page.
 */
export function More() {
  return useShell().profile ? <WithPage /> : <Listed />;
}

function WithPage() {
  const plan = usePlanLive();
  const bank = useBankLine();
  // A tablet has them at its side, always in sight.
  const beside = usePad();
  const camps = usePanel<CampaignList>('/v1/me/campaigns');
  return (
    <Listed
      reads={[{ reload: plan.load }, bank, camps]}
      page={[
        ...(beside
          ? []
          : [
              <Item
                key="camps"
                icon="flag"
                title="Campaigns"
                small={
                  camps.data ? campaignsLine(camps.data.campaigns) : undefined
                }
                href={LIST}
              />,
            ]),
        <Item key="paid" icon="bank" title="Bank account" small={bank.line} />,
        <Item
          key="plan"
          icon="star"
          title="Plan"
          small={planLine(plan)}
          needs={planNeeds(plan)}
        />,
      ]}
    />
  );
}

const NO_READS: NonNullable<Reads> = [];
function Listed({
  page = [],
  reads = NO_READS,
}: {
  /** The rows that are about a page. */
  page?: ReactElement[];
  reads?: NonNullable<Reads>;
}) {
  const t = useTheme();
  const shell = useShell();
  const { account } = useAccount();
  const { profile, hats, more, roles } = shell;
  // Not by the address: beside this list on an iPad it is that of whatever is open.
  const own = currentHat([...hats], MORE, '');
  // The sheet has covered the address of whatever place is under it.
  const here = hats.find((hat) => keyOf(hat) === standing.at) ?? own;
  const recovery = usePanel<RecoveryEmailStatus>('/v1/me/recovery-email', {
    live: ['account.changed'],
  });
  const all = [...reads, recovery];
  // Back from a page of it: what that changed shows here.
  const again = () => all.forEach((read) => void read?.reload());
  useReturn(again);
  useChanged(MORE, again);
  // On an iPad, what is open beside it.
  const open = useOpenRow(profile ? 'paid' : 'security', false);
  const { at } = useGlobalSearchParams<{ at?: string }>();
  const work = hats.find(
    (hat) => hat.kind === 'work' && (!at || hat.memberId === at),
  );
  const noWayBack = recovery.data?.confirmed === false;
  const has = (href: string) => more.some((link) => link.href === href);
  // One that waits, and an invitation's link that was opened: either way Work has it.
  const invited =
    (roles?.invitations ?? 0) > 0 ||
    (has(WORK) && !hats.some((hat) => hat.kind === 'work'));
  const { canAddBusiness, giving } = shell;
  return (
    <OpenContext value={open}>
      <Screen title="Account" small testID="more" reads={all}>
        <Moves />
        {shell.test && (
          <Notice
            quiet
            icon="info"
            body={[shell.test.label, shell.test.sentence]
              .filter(Boolean)
              .join('. ')}
          />
        )}
        <Section inset="face" testID="places">
          {hats.map((hat) => (
            <Place
              key={keyOf(hat)}
              hat={hat}
              current={hat === here}
              open={open === 'work' && hat === work}
            />
          ))}
          {invited && (
            <ListRow
              title="Invitation to work somewhere"
              before={<Face icon="shop" size={FACE} />}
              href={WORK}
              open={open === 'work' && !work}
            />
          )}
          {!profile && (
            <ListRow
              title="Turn on your own page"
              ink="link"
              chev={false}
              href={`${SETTINGS}/own-page`}
              open={open === 'own-page'}
            />
          )}
          {(canAddBusiness || giving) && (
            <ListRow
              title={
                !giving
                  ? 'Add a business'
                  : !canAddBusiness
                    ? GIVING_COPY.setup.hatAdd
                    : 'Add a business or organisation'
              }
              ink="link"
              chev={false}
              href={
                !giving
                  ? '/dashboard/business/apply'
                  : !canAddBusiness
                    ? '/dashboard/giving/register'
                    : `${SETTINGS}/add`
              }
              open={open === 'add'}
            />
          )}
        </Section>
        <Section inset="icon">
          {[
            ...page,
            <Item
              key="security"
              icon="lock"
              title="Sign-in and security"
              small={
                noWayBack
                  ? 'Add a recovery email'
                  : account?.email
                    ? maskEmail(account.email)
                    : ''
              }
              needs={noWayBack}
            />,
          ]}
        </Section>
        <Section inset="icon">
          <Item icon="bell" title="Notifications" />
          <LookRow />
          {profile && <Item icon="box" title="Your data" />}
          {has(REFERRALS) && (
            <Item icon="tips" title="Referrals" href={REFERRALS} />
          )}
          <Item icon="help" title="Help" href="/dashboard/help" />
          <Item
            icon="news"
            title="What’s new"
            href={WHATS_NEW}
            end={shell.newUpdates && <Dot label="something new" />}
          />
        </Section>
        <SignOut email={Boolean(account?.email)} />
        <View style={styles.links}>
          <TextButton label="Privacy" color={t.link} href="/legal/privacy" />
          <TextButton label="Terms" color={t.link} href="/legal/terms" />
        </View>
      </Screen>
    </OpenContext>
  );
}

/** On an iPad: the row that is open beside the list. */
const OpenContext = createContext<string | null>(null);

const PART: Record<string, string> = {
  'Bank account': 'paid',
  Plan: 'plan',
  'Sign-in and security': 'security',
  Notifications: 'notifications',
  'Your data': 'data',
};
/** Something that is set, and what to. */
const Item = ({
  icon,
  title,
  small,
  href = `${SETTINGS}/${PART[title]}`,
  needs = false,
  end,
}: {
  icon: IconName;
  title: string;
  small?: string;
  href?: string;
  /** Something about it needs them. */
  needs?: boolean;
  end?: ReactNode;
}) => {
  const t = useTheme();
  const open = useContext(OpenContext);
  return (
    <ListRow
      open={open !== null && open === rowOf(href)}
      icon={icon}
      title={title}
      small={small}
      lines={1}
      href={href}
      end={needs ? <Icon name="warn" color={t.bad} size={20} /> : end}
      label={
        needs
          ? `${title}, ${small}, needs your attention`
          : [title, small, end && 'something new'].filter(Boolean).join(', ')
      }
    />
  );
};

/** What a place is, in a word or two; one TipMe is still checking, or has stopped, says so. */
function placeWords(hat: Hat): string {
  if (hat.kind === 'page') return `@${hat.handle}`;
  if (hat.kind === 'work') return 'You get tips here';
  if (hat.kind === 'giving') return 'Giving';
  if (hat.status === 'pending') return 'Business, waiting for TipMe';
  if (hat.status === 'suspended') return 'Business, paused by TipMe';
  return 'Business';
}
function Place({
  hat,
  current,
  open,
}: {
  hat: Hat;
  current: boolean;
  /** On an iPad: it is what is open beside the list. */
  open: boolean;
}) {
  const t = useTheme();
  const { profile } = useShell();
  const name =
    hat.kind === 'page'
      ? (profile?.displayName ?? `@${hat.handle}`)
      : hat.kind === 'work'
        ? `${hat.businessName}, ${hat.locationName}`
        : hat.name;
  const what = placeWords(hat);
  return (
    <ListRow
      title={name}
      small={what}
      lines={1}
      before={
        hat.kind === 'page' ? (
          <Photo
            who={{ name, avatarPath: profile?.avatarPath ?? null }}
            size={FACE}
          />
        ) : (
          <Logo
            name={name}
            src={logoOf(hat)}
            size={FACE}
            letter={
              <Face
                icon={
                  hat.kind === 'work'
                    ? 'cal'
                    : hat.kind === 'giving'
                      ? 'tips'
                      : 'shop'
                }
                size={FACE}
              />
            }
          />
        )
      }
      href={hat.kind === 'work' ? `${WORK}?at=${hat.memberId}` : hatHref(hat)}
      chev={!current}
      open={open}
      end={current && <Icon name="check" color={t.link} size={17} width={3} />}
      label={`${name}, ${what}${current ? ', open now' : ''}`}
    />
  );
}

/** Asked about first: by the row on an iPhone, in the middle on Android. */
function SignOut({ email }: { email: boolean }) {
  const { signOut } = useShell();
  const row = useRef<ComponentRef<typeof View>>(null);
  const [busy, setBusy] = useState(false);
  const [unheard, setUnheard] = useState(false);
  const leave = async () => {
    setBusy(true);
    setUnheard(false);
    if (await signOut()) return;
    setBusy(false);
    setUnheard(true);
  };
  return (
    <Section
      foot={
        unheard &&
        'We couldn’t sign you out. Check your connection and try again.'
      }
      bad
    >
      <View ref={row} collapsable={false}>
        <ListRow
          title="Sign out"
          ink="bad"
          busy={busy}
          end={busy && <ActivityIndicator />}
          onPress={() =>
            Ask.sure(
              row.current,
              {
                words: email
                  ? 'You’ll need a code from your email to sign in again.'
                  : 'Your page stays live and tips still reach you.',
                yes: 'Sign out',
              },
              () => void leave(),
            )
          }
        />
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({
  links: { flexDirection: 'row', justifyContent: 'center', gap: 24 },
});
