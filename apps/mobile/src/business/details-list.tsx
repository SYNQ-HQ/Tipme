import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Ask } from '~/ui/ask';
import { useBusinessLogo } from '@/app/dashboard/business/sections/use-details';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { announceRolesChanged, removeManager } from '@/lib/business/setup-api';
import { useOpenRow } from '~/pad/beside';
import { FirstOf } from '~/pad/two';
import { Logo } from '~/ui/avatar';
import { ListRow, Section } from '~/ui/list';
import { PicturePull } from '~/ui/picture-pull';
import { buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { seeOnWeb } from '~/ui/see';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Contact } from './contact';
import { inBusiness, type InBusiness } from './place';
import { Plan, planName } from './plan-page';
import { FAILED, useRun } from './sheets';
import { WEB_HOST } from './sign-picture';
import { askFirst } from './team-pages';

export const DETAILS = '/dashboard/business/details';
const FACE = 96;

/** Who the business is, whom TipMe writes to, its bank and its plan. */
export const Details = inBusiness('Details', Drawn, { small: false });

/** The list; on an iPad, where it keeps its place, the first of its pages open beside it. */
export const DetailsBeside = () => (
  <FirstOf
    list={<Details />}
    draw={(page) => (page === 'contact' ? <Contact /> : <Plan />)}
  />
);

function Drawn(here: InBusiness) {
  const { business, page, owner, money, plan } = here;
  const t = useTheme();
  const router = useRouter();
  const stop = useStop(here);
  const first = owner ? 'contact' : business.plan ? 'plan' : null;
  const open = useOpenRow(first, !first);
  const address = `/b/${business.slug}`;
  const loaded = money?.loaded;
  // Read once for the balance and the bank; its own page says more, also when this didn't come.
  const bank =
    loaded?.kind === 'ready' && loaded.quote && 'destination' in loaded.quote
      ? loaded.quote.destination
      : null;
  const ready = money && loaded?.kind !== 'off' && page.sharesOn;
  return (
    <Screen
      title="Details"
      testID="business-details"
      reads={[
        { reload: async () => page.refresh() },
        { reload: async () => money?.load() },
      ]}
      act={
        business.status === 'verified'
          ? {
              label: 'See it as a customer',
              icon: 'eye',
              onPress: () => seeOnWeb(address),
            }
          : null
      }
    >
      <View style={styles.who}>
        {owner ? (
          <BusinessLogo business={business} onChange={page.onChange} />
        ) : (
          <Logo name={business.name} src={page.logo} size={FACE} />
        )}
        <Txt kind="lead" color={t.ink} center style={styles.name}>
          {business.name}
        </Txt>
        <Txt kind="small" color={t.cardQuiet} center>
          {`${WEB_HOST}${address}`}
        </Txt>
      </View>
      {owner && (
        <Section>
          {[
            <ListRow
              key="contact"
              title="Contact for TipMe"
              href={`${DETAILS}/contact`}
              open={open === 'contact'}
            />,
            ready && (
              <ListRow
                key="bank"
                title="Bank account"
                value={bank ? `${bank.bankName} ••${bank.last4}` : undefined}
                label={
                  bank
                    ? `Bank account, ${bank.bankName} ••${bank.last4}`
                    : undefined
                }
                href={`${DETAILS}/bank`}
                open={open === 'bank'}
              />
            ),
            business.plan && (
              <ListRow
                key="plan"
                title="Plan"
                value={planName(plan?.pro?.plan ?? business.plan)}
                label={`Plan, ${planName(plan?.pro?.plan ?? business.plan)}`}
                href={`${DETAILS}/plan`}
                open={open === 'plan'}
              />
            ),
          ].filter(Boolean)}
        </Section>
      )}
      {!owner ? (
        <Section foot="Only an owner can change these.">
          {business.plan && (
            <ListRow
              title="Plan"
              value={planName(plan?.pro?.plan ?? business.plan)}
              label={`Plan, ${planName(plan?.pro?.plan ?? business.plan)}`}
              href={`${DETAILS}/plan`}
              open={open === 'plan'}
            />
          )}
        </Section>
      ) : business.slugLocked ? (
        <Section foot="Printed codes use them, so TipMe changes them for you.">
          <ListRow
            title="Ask to change the name or address"
            href="/dashboard/help"
          />
        </Section>
      ) : (
        <Section foot="The link can’t change once TipMe has checked it.">
          <ListRow
            title="Name and link"
            href={`${DETAILS}/name`}
            open={open === 'name'}
          />
        </Section>
      )}
      {stop && (
        <Section foot={stop.problem} bad>
          <ListRow
            title="Stop running this business"
            ink="bad"
            busy={stop.busy}
            onPress={() =>
              stop.onlyOwner
                ? Ask.alert(
                    'Add another owner first',
                    'You’re the only one, and the business needs somebody to run it.',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Invite',
                        isPreferred: true,
                        onPress: () =>
                          router.push(
                            '/dashboard/business/invite?as=owner' as never,
                          ),
                      },
                    ],
                  )
                : askFirst(
                    `Stop running ${business.name}?`,
                    'Another owner can invite you again.',
                    'Stop',
                    stop.go,
                  )
            }
          />
        </Section>
      )}
    </Screen>
  );
}

/** Stepping down, an owner's alone (the server's rule); null until it is known who else runs it. */
function useStop({ business, managers, owner }: InBusiness) {
  const router = useRouter();
  const { busy, problem, go } = useRun();
  const you = managers.rows?.find((row) => row.you);
  if (!you || !owner) return null;
  return {
    busy,
    problem,
    onlyOwner:
      managers.rows!.filter((row) => row.role === 'owner').length === 1,
    go: () =>
      void go(async () => {
        const result = await removeManager(business.id, you.managerId);
        if (!result.ok && result.status !== 404) {
          buzz.refused();
          return result.code === 'BUSINESS_LAST_OWNER'
            ? 'Add another owner first. The business needs somebody to run it.'
            : FAILED;
        }
        buzz.done();
        say('You stepped down');
        // Nothing here is theirs any more: to their own place, then the list of places is read again.
        router.dismissTo('/dashboard' as never);
        announceRolesChanged();
      }),
  };
}

function BusinessLogo({
  business,
  onChange,
}: Pick<InBusiness, 'business'> & {
  onChange: InBusiness['page']['onChange'];
}) {
  const { logo, busy, error, save, removeLogo } = useBusinessLogo(
    business,
    onChange,
  );
  return (
    <ImagePicker
      kind="logo"
      keepAlpha
      hasImage={Boolean(business.logoPath)}
      tile={<Logo name={business.name} src={logo} size={FACE} />}
      limits=""
      error={error}
      disabled={busy}
      onSave={save}
      around={(picture, { choose, take, saving }) => (
        <PicturePull
          what="logo"
          has={Boolean(business.logoPath)}
          busy={saving || busy}
          choose={choose}
          take={take}
          remove={() => void removeLogo()}
        >
          {picture}
        </PicturePull>
      )}
    />
  );
}

const styles = StyleSheet.create({
  who: { alignItems: 'center', gap: 1, marginBottom: 20 },
  name: { marginTop: 10 },
});
