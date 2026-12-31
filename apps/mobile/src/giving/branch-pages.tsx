import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import type { GivingBranchRow } from '@tipme/contracts';
import { useOnline } from '@/components/use-online';
import { closeGivingBranch, setGivingBranchesOn } from '@/lib/giving/setup-api';
import { whyRefused } from '@/lib/redesign-giving-lists';
import { useRun } from '~/business/sheets';
import { askFirst } from '~/business/team-pages';
import { EditPage } from '~/page/edit';
import { ListField, ListRow, ListSwitch, Section, ValueRow } from '~/ui/list';
import { Alone, Empty } from '~/ui/parts';
import { buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { ListWait, pausedLine } from './lists';
import {
  inGiving,
  useBranches,
  useCats,
  type Branches,
  type InGiving,
} from './place';
import { LINK } from './purposes';
import { useBranchForm } from './use-branch-form';

const AT = '/dashboard/giving';
type Drawn = InGiving & { list: Branches };

/** Its branches, each with its own page and codes. Part of Giving Pro, which the app only names. */
export const AllBranches = inGiving(
  'Branches',
  (here) => {
    const list = useBranches();
    if (here.organisation.plan !== 'pro')
      return (
        <Screen title="Branches" small middle testID="giving-branches">
          <WithPro />
        </Screen>
      );
    return list?.rows ? (
      <List {...here} list={list} />
    ) : (
      <ListWait title="Branches" list={list} />
    );
  },
  { part: 'branches' },
);

const WithPro = () => (
  <Alone
    icon="tips"
    title="Branches come with Giving Pro"
    body="Each branch gets its own page, its own codes, and someone to look after it."
  />
);

function List({ organisation, page, list }: Drawn) {
  const router = useRouter();
  const online = useOnline();
  const cats = useCats();
  const { busy, problem, go } = useRun();
  const { id, name, status, branchesOn } = organisation;
  const paused = status === 'suspended';
  const rows = list.rows ?? [];
  const open = rows.filter((branch) => !branch.closed);
  const closed = rows.filter((branch) => branch.closed);
  const turn = (on: boolean) =>
    void go(async () => {
      const result = await setGivingBranchesOn(id, on);
      if (!result.ok) return whyRefused(result);
      page.onChange(result.data);
      // What shows at one branch follows it.
      cats?.retry();
      say('Saved');
    });
  return (
    <Screen
      title="Branches"
      small
      middle={rows.length === 0}
      testID="giving-branches"
      reads={[{ reload: async () => list.retry() }]}
      act={
        paused
          ? null
          : {
              label: 'Add a branch',
              icon: 'plus',
              disabled: !online,
              onPress: () => router.push(`${AT}/branch` as never),
            }
      }
    >
      {rows.length === 0 ? (
        <Empty
          title="No branches yet"
          body="Add one and it gets its own page and codes."
          action={
            paused ? undefined : { label: 'Add a branch', href: `${AT}/branch` }
          }
        />
      ) : (
        <Section
          foot={
            problem ||
            (paused
              ? pausedLine(name)
              : branchesOn
                ? undefined
                : 'People see one page for the whole organisation. Your branches are kept.')
          }
          bad={problem !== ''}
        >
          <ListSwitch
            label="People choose a branch"
            value={branchesOn}
            busy={busy}
            disabled={paused}
            onChange={turn}
          />
        </Section>
      )}
      {open.length > 0 && (
        <Section foot="Each has its own page and codes.">
          {open.map((branch) => (
            <ListRow
              key={branch.id}
              title={branch.name}
              value={branch.city}
              href={paused ? undefined : `${AT}/page/branches/${branch.id}`}
            />
          ))}
        </Section>
      )}
      {closed.length > 0 && (
        <Section
          name="Closed"
          foot="Their pages and codes open your main page."
        >
          {closed.map((branch) => (
            <ListRow key={branch.id} title={branch.name} ink="quiet" />
          ))}
        </Section>
      )}
    </Screen>
  );
}

function Fields({
  form,
  slug,
  foot,
}: {
  form: ReturnType<typeof useBranchForm> & { busy: boolean };
  /** The organisation's own. */
  slug: string;
  foot: string;
}) {
  const { fields, form: refused } = form.told;
  const wrong = [fields['name'], fields['city'], fields['slug'], refused]
    .filter(Boolean)
    .join(' ');
  return (
    <Section foot={wrong || foot} bad={wrong !== ''}>
      <ListField
        label="Name"
        wrong={Boolean(fields['name'])}
        value={form.name}
        maxLength={60}
        autoComplete="off"
        autoCapitalize="words"
        placeholder="Yaba"
        editable={!form.busy}
        onChangeText={form.setName}
      />
      <ListField
        label="City"
        wrong={Boolean(fields['city'])}
        value={form.city}
        maxLength={60}
        autoComplete="postal-address-locality"
        textContentType="addressCity"
        placeholder="Lagos"
        editable={!form.busy}
        onChangeText={form.setCity}
      />
      {form.slugOpen ? (
        <ListField
          {...LINK}
          label="Link"
          says="End of the link"
          hideLabel
          wrong={Boolean(fields['slug'])}
          lead={`…/${slug}/`}
          value={form.slug}
          editable={!form.busy}
          onChangeText={form.setSlug}
        />
      ) : (
        <ValueRow label="Link">{`…/${slug}/${form.slug}`}</ValueRow>
      )}
    </Section>
  );
}

/** One branch: its name and city, and closing it. */
export const EditBranch = inGiving('Branch', ABranch, {
  part: 'branches',
  rows: 3,
});

function ABranch(here: InGiving) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const list = useBranches();
  const open = list?.rows?.find((one) => one.id === id && !one.closed);
  // Closed from here, it stays drawn while the page slides away.
  const [was, setWas] = useState(open);
  if (!was && open) setWas(open);
  const branch = open ?? was;
  const { plan, status, name } = here.organisation;
  if (plan === 'pro' && !list?.rows)
    return <ListWait title="Branch" list={list} rows={3} />;
  if (!list || !branch || plan !== 'pro' || status === 'suspended')
    return (
      <Screen title="" small middle>
        {plan !== 'pro' ? (
          <WithPro />
        ) : branch ? (
          <Alone title={pausedLine(name)} />
        ) : (
          <Alone
            icon="shop"
            title="We can’t find this branch"
            body="It may be closed."
          />
        )}
      </Screen>
    );
  return <OneBranch {...here} list={list} branch={branch} />;
}

function OneBranch({
  organisation,
  list,
  branch,
}: Drawn & { branch: GivingBranchRow }) {
  const router = useRouter();
  const cats = useCats();
  const [saving, setSaving] = useState(false);
  const changed = (next: GivingBranchRow) => {
    list.rowProps(branch).onSaved(next);
    // Read again: an earlier read, still on its way, would put the old list back.
    list.retry();
    cats?.retry();
  };
  const form = useBranchForm({
    organisation,
    branch,
    busy: saving,
    setBusy: setSaving,
    onSaved: (saved) => {
      changed(saved);
      buzz.done();
      say('Saved');
    },
  });
  const { busy, problem, go } = useRun();
  const [closed, setClosed] = useState(false);
  // Once nothing holds the page any more.
  useEffect(() => {
    if (closed) router.back();
  }, [closed, router]);
  const close = () =>
    askFirst(
      `Close ${branch.name}?`,
      'You can’t open it again. Its codes open your main page, and its gifts stay in your records.',
      'Close',
      () =>
        void go(async () => {
          const result = await closeGivingBranch(organisation.id, branch.id);
          if (!result.ok) {
            buzz.refused();
            return whyRefused(result);
          }
          buzz.done();
          say(`${branch.name} is closed`);
          setClosed(true);
          changed({ ...branch, closed: true });
        }),
    );
  return (
    <EditPage
      title={branch.name}
      changed={form.changed && !closed}
      busy={(saving || busy) && !closed}
      save={form.save}
      testID="giving-branch"
    >
      <Fields
        form={{ ...form, busy: saving }}
        slug={organisation.slug}
        foot={
          form.slugOpen
            ? 'You can change the link until TipMe has checked you.'
            : 'The link stays, so printed codes keep working.'
        }
      />
      <Section foot={problem} bad>
        <ListRow
          title="Close this branch"
          ink="bad"
          busy={busy}
          onPress={close}
        />
      </Section>
    </EditPage>
  );
}

/** A new one, on its own sheet. */
export const NewBranch = inGiving('New branch', AddBranch, {
  part: 'branches',
  rows: 3,
});

function AddBranch({ organisation }: InGiving) {
  const navigation = useNavigation();
  const list = useBranches();
  const [busy, setBusy] = useState(false);
  const { plan, status, name, slug } = organisation;
  const form = useBranchForm({
    organisation,
    branch: null,
    busy,
    setBusy,
    onSaved: () => {
      list?.retry();
      buzz.done();
      say('Added');
      navigation.getParent()?.goBack();
    },
  });
  if (plan !== 'pro' || status === 'suspended')
    return (
      <Screen title="New branch" small middle>
        {plan !== 'pro' ? <WithPro /> : <Alone title={pausedLine(name)} />}
      </Screen>
    );
  return (
    <Screen
      title="New branch"
      small
      held={busy}
      testID="giving-branch-new"
      act={{
        label: 'Add',
        main: true,
        disabled: busy,
        onPress: () => void form.save(),
      }}
    >
      <Fields
        form={{ ...form, busy }}
        slug={slug}
        foot={
          form.pending
            ? 'You can change the link until TipMe has checked you.'
            : 'The link can’t change later.'
        }
      />
    </Screen>
  );
}
