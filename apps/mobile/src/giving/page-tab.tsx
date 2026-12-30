import type { ComponentType } from 'react';
import { StyleSheet, View } from 'react-native';
import { useGivingImage } from '@/app/dashboard/giving/sections/use-giving-profile';
import { useRouteWaits } from '@/components/dashboard-redesign/giving-reads';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { readsOrganisationMoney } from '@/lib/giving/giving-settlement-view';
import { lookLine } from '@/lib/redesign-giving-details';
import { detailsLine } from '@/lib/redesign-giving-start';
import { useOpenRow } from '~/pad/beside';
import { FirstOf } from '~/pad/two';
import { Logo } from '~/ui/avatar';
import { ListRow, Section } from '~/ui/list';
import { Dot, Notice } from '~/ui/parts';
import { PicturePull } from '~/ui/picture-pull';
import { Screen } from '~/ui/screen';
import { seeOnWeb } from '~/ui/see';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Asked } from './asked-page';
import { AllBranches } from './branch-pages';
import { useVisits } from './page';
import {
  inGiving,
  ON_PAGE,
  useBranches,
  useCats,
  type InGiving,
} from './place';
import { Plan } from './plan-page';
import { Purposes } from './purposes';

export const PAGE = '/dashboard/giving/page';
const AT = PAGE;
const FACE = 96;

/** What people see when they give, and what TipMe knows about the organisation. */
export const GivingPage = inGiving('Page', Drawn, {
  part: ON_PAGE,
  small: false,
});

const BESIDE: Record<string, ComponentType> = {
  purposes: Purposes,
  branches: AllBranches,
  asked: Asked,
  plan: Plan,
};
/** The list; on an iPad, where it keeps its place, the first of its pages open beside it. */
export const PageBeside = () => (
  <FirstOf
    list={<GivingPage />}
    draw={(first) => {
      const Beside = BESIDE[first];
      return Beside && <Beside />;
    }}
  />
);

function Drawn({ organisation, page, has }: InGiving) {
  const t = useTheme();
  const { id, name, slug, status, role, plan } = organisation;
  const verified = status === 'verified';
  const details = has('details');
  const cats = useCats();
  const branches = useBranches();
  const waits = useRouteWaits(
    organisation,
    `page ${useVisits()}`,
    details && verified,
  );
  const standing = detailsLine(organisation);
  const first = has('cats')
    ? 'purposes'
    : has('branches')
      ? 'branches'
      : details
        ? 'asked'
        : has('plan')
          ? 'plan'
          : null;
  const beside = useOpenRow(first, !first);
  const open = branches?.pro
    ? branches.rows?.filter((branch) => !branch.closed).length
    : undefined;
  return (
    <Screen
      title="Page"
      testID="giving-page"
      reads={[
        { reload: page.refresh },
        { reload: async () => cats?.retry() },
        { reload: async () => branches?.retry() },
      ]}
      act={
        verified
          ? {
              label: 'See your page',
              icon: 'eye',
              onPress: () => seeOnWeb(`/give/${slug}`),
            }
          : null
      }
    >
      <View style={styles.who}>
        {details ? (
          <OwnLogo organisation={organisation} page={page} />
        ) : (
          <Logo name={name} src={page.logo} size={FACE} />
        )}
        <Txt kind="lead" color={t.ink} center style={styles.name}>
          {name}
        </Txt>
        {verified && (
          <Txt kind="small" color={t.cardQuiet} center>
            Checked by TipMe
          </Txt>
        )}
      </View>
      {status === 'suspended' && (
        <Notice
          title="Paused by TipMe"
          body="Your page doesn’t take gifts for now."
          action={{ label: 'Contact TipMe', href: '/dashboard/help' }}
        />
      )}
      {details && standing.opens && (
        <Section>
          <ListRow
            title={standing.title}
            small={standing.now}
            href={`${AT}/check`}
            open={beside === 'check'}
            end={standing.needsYou && <Dot label="Needs your attention" />}
          />
        </Section>
      )}
      <Section>
        {[
          has('cats') && (
            <ListRow
              key="purposes"
              title="What people give to"
              value={cats?.rows ? String(cats.showing) : undefined}
              href={`${AT}/purposes`}
              open={beside === 'purposes'}
            />
          ),
          has('branches') && (
            <ListRow
              key="branches"
              title="Branches"
              value={open === undefined ? undefined : String(open)}
              href={`${AT}/branches`}
              open={beside === 'branches'}
            />
          ),
          details && (
            <ListRow
              key="asked"
              title="What people are asked"
              href={`${AT}/asked`}
              open={beside === 'asked'}
            />
          ),
        ].filter(Boolean)}
      </Section>
      {details && (
        <Section>
          <ListRow
            title="Design"
            value={lookLine(organisation)}
            href="/dashboard/giving/look"
          />
          <ListRow
            title="About"
            href={`${AT}/about`}
            open={beside === 'about'}
          />
        </Section>
      )}
      <Section>
        {[
          readsOrganisationMoney(role) && status !== 'pending' && (
            <ListRow
              key="bank"
              title="Bank account"
              href={`${AT}/bank`}
              open={beside === 'bank'}
            />
          ),
          details && verified && (
            <ListRow
              key={`reach ${id}`}
              title="How gifts reach you"
              href={`${AT}/reach`}
              open={beside === 'reach'}
              end={waits && <Dot label="Needs your attention" />}
            />
          ),
          details && (
            <ListRow
              key="contact"
              title="Contact for TipMe"
              href={`${AT}/contact`}
              open={beside === 'contact'}
            />
          ),
          has('plan') && (
            <ListRow
              key="plan"
              title="Plan"
              value={plan === 'pro' ? 'Giving Pro' : 'Giving Free'}
              href={`${AT}/plan`}
              open={beside === 'plan'}
            />
          ),
        ].filter(Boolean)}
      </Section>
    </Screen>
  );
}

/** It can be changed, and not taken away: the server has no way to. */
function OwnLogo({
  organisation,
  page,
}: Pick<InGiving, 'organisation' | 'page'>) {
  const { key, shown, busy, save } = useGivingImage({
    organisation,
    onChange: page.onChange,
    kind: 'logo',
  });
  return (
    <ImagePicker
      kind="logo"
      keepAlpha
      hasImage={Boolean(key)}
      tile={<Logo name={organisation.name} src={shown} size={FACE} />}
      limits=""
      disabled={busy}
      onSave={save}
      around={(picture, { choose, take, saving }) => (
        <PicturePull
          what="logo"
          has={Boolean(key)}
          busy={saving || busy}
          choose={choose}
          take={take}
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
