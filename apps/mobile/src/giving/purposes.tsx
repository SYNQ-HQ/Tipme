import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { GIVING_ICONS, type GivingIcon } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce, GIVING_FREE_CATEGORY_LIMIT } from '@tipme/domain';
import type { CategoryRowProps } from '@/app/dashboard/giving/sections/use-giving-categories';
import { useOnline } from '@/components/use-online';
import { reorderGivingCategories } from '@/lib/giving/setup-api';
import { purposeNote, whyRefused } from '@/lib/redesign-giving-lists';
import { useRun } from '~/business/sheets';
import { askFirst } from '~/business/team-pages';
import { EditPage } from '~/page/edit';
import { Order } from '~/page/order';
import { ListField, ListRow, ListSwitch, Section, ValueRow } from '~/ui/list';
import { Alone, Empty, Problem } from '~/ui/parts';
import { buzz, Press } from '~/ui/press';
import { PullRow } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { CategoryIcon } from './category-icon';
import { ListWait, pausedLine } from './lists';
import { inGiving, useCats, type Cats, type InGiving } from './place';
import {
  erasePurpose,
  removePurpose,
  useNewPurpose,
  usePurposeForm,
} from './use-purpose-form';

const AT = '/dashboard/giving';
const TITLE = 'What people give to';
const { icons: PICTURES } = GIVING_COPY.setup.categories;
/** An end of a link: small letters, with nothing put right by the phone. */
export const LINK = {
  autoCapitalize: 'none',
  autoComplete: 'off',
  autoCorrect: false,
  spellCheck: false,
  maxLength: 30,
} as const;

/** A branch admin adds only while people can give at their branch. */
const closedOff = (organisation: InGiving['organisation'], list: Cats) =>
  list.branchAdmin &&
  (!branchesInForce(organisation) || !list.own || list.own.closed);

/** What people give to, in the order they see it: dragged to change that, pressed to change one. */
export const Purposes = inGiving(
  TITLE,
  ({ organisation }) => {
    const list = useCats();
    return list?.rows ? (
      <AllPurposes organisation={organisation} list={list} />
    ) : (
      <ListWait title={TITLE} list={list} />
    );
  },
  { part: 'cats' },
);

function AllPurposes({
  organisation,
  list,
}: Pick<InGiving, 'organisation'> & { list: Cats }) {
  const router = useRouter();
  const online = useOnline();
  const { busy, problem, go, setProblem } = useRun();
  // As it was just put, until the list is read again.
  const [put, setPut] = useState<{
    rows: Cats['rows'];
    ids: readonly string[];
  } | null>(null);
  const { branchAdmin, own } = list;
  const paused = organisation.status === 'suspended';
  const shut = closedOff(organisation, list);
  const mayAdd = list.canAdd && !paused && !shut;
  const lines = list
    .rowProps(list.live)
    // A branch admin can't change the organisation's own, so a hidden one is nothing to them.
    .filter(({ editable, category }) => editable || !category.hidden);
  const mine = lines.filter(({ editable }) => editable);
  const ordered =
    put && put.rows === list.rows
      ? [...mine].sort(
          (a, b) =>
            put.ids.indexOf(a.category.id) - put.ids.indexOf(b.category.id),
        )
      : mine;
  const theirs = lines.filter(({ editable }) => !editable);
  const old = list.rowProps(list.archived).filter(({ editable }) => editable);
  const drags = !paused && ordered.length > 1;

  const move = async ({ category }: CategoryRowProps, by: number) => {
    const ids = ordered.map((line) => line.category.id);
    const from = ids.indexOf(category.id);
    const to = from + by;
    const next = ids.toSpliced(from, 1).toSpliced(to, 0, category.id);
    let moved = false;
    await go(async () => {
      // Only the ones it passed: they change places among themselves.
      const result = await reorderGivingCategories(
        organisation.id,
        next.slice(Math.min(from, to), Math.max(from, to) + 1),
      );
      if (!result.ok) return whyRefused(result);
      moved = true;
      setPut({ rows: list.rows, ids: next });
      list.retry();
    });
    return moved;
  };
  const erase = (line: CategoryRowProps) =>
    askFirst(
      `Delete ${line.category.name}?`,
      'This works only if it never had a gift. You can’t undo it.',
      'Delete',
      () =>
        void go(async () => {
          const done = await erasePurpose(line);
          if ('refused' in done) return done.refused;
          list.retry();
          say(done.said);
        }),
    );

  const row = (line: CategoryRowProps, i: number, grip?: ReactNode) => {
    const { category, editable, branchName } = line;
    const { id, name } = category;
    return (
      <ListRow
        key={id}
        title={name}
        // Under "Only at Yaba" there is no need to say it again.
        value={
          purposeNote(category, branchAdmin ? null : branchName) || undefined
        }
        before={grip}
        href={editable && !paused ? `${AT}/page/purposes/${id}` : undefined}
        acts={
          grip
            ? [
                ...(i > 0
                  ? [
                      {
                        name: 'up',
                        label: 'Move up',
                        onPress: () => void move(line, -1),
                      },
                    ]
                  : []),
                ...(i < ordered.length - 1
                  ? [
                      {
                        name: 'down',
                        label: 'Move down',
                        onPress: () => void move(line, 1),
                      },
                    ]
                  : []),
              ]
            : undefined
        }
      />
    );
  };
  const foot = [
    paused
      ? pausedLine(organisation.name)
      : drags &&
        (branchAdmin
          ? 'Drag to change their order.'
          : 'People see them in this order. Drag to change it.'),
    !branchAdmin &&
      organisation.plan === 'free' &&
      organisation.status !== 'pending' &&
      `${list.showing} of ${GIVING_FREE_CATEGORY_LIMIT} showing on Giving Free.`,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <Screen
      title={TITLE}
      small
      held={busy}
      middle={lines.length === 0 && old.length === 0}
      testID="giving-purposes"
      reads={[{ reload: async () => list.retry() }]}
      act={
        mayAdd
          ? {
              label: 'Add',
              icon: 'plus',
              disabled: !online,
              onPress: () => {
                setProblem('');
                router.push(`${AT}/purpose` as never);
              },
            }
          : null
      }
    >
      <Problem>{problem}</Problem>
      {ordered.length > 0 && (
        <Section
          name={
            branchAdmin ? `Only at ${own?.name ?? 'your branch'}` : undefined
          }
          foot={foot}
        >
          {drags ? (
            <Order
              key="order"
              items={ordered}
              keyOf={({ category }) => category.id}
              disabled={busy}
              onMove={move}
            >
              {row}
            </Order>
          ) : (
            ordered.map((line, i) => row(line, i))
          )}
        </Section>
      )}
      {branchAdmin && (
        <Section
          name="At every branch"
          foot={`The owner and HQ admins look after these.${
            shut
              ? ' Your branch isn’t open to people who give, so you can’t add one now.'
              : ''
          }`}
        >
          {theirs.length > 0 ? (
            theirs.map((line, i) => row(line, i))
          ) : (
            <ListRow title="None yet" ink="quiet" />
          )}
        </Section>
      )}
      {lines.length === 0 && !branchAdmin && (
        <Empty
          title="Nothing to give to yet"
          body="Add a purpose so people can choose it."
          action={mayAdd ? { label: 'Add', href: `${AT}/purpose` } : undefined}
        />
      )}
      {old.length > 0 && (
        <Section
          name="Not used any more"
          foot="Any gifts to these are still in your records."
        >
          {old.map((line) => (
            <Old
              key={line.category.id}
              name={line.category.name}
              onDelete={paused || busy ? undefined : () => erase(line)}
            />
          ))}
        </Section>
      )}
    </Screen>
  );
}

function Old({ name, onDelete }: { name: string; onDelete?: () => void }) {
  const t = useTheme();
  return (
    <ListRow
      title={name}
      label={onDelete ? `${name}. Delete it` : undefined}
      end={onDelete && <Txt color={t.bad}>Delete</Txt>}
      onPress={onDelete}
    />
  );
}

/** One purpose: its name, its picture, whether people see it, and taking it away. */
export const EditPurpose = inGiving(TITLE, APurpose, { part: 'cats' });

function APurpose({ organisation }: InGiving) {
  const list = useCats();
  const { id } = useLocalSearchParams<{ id: string }>();
  const line = list?.rows
    ? list
        .rowProps(list.live)
        .find(({ category, editable }) => editable && category.id === id)
    : undefined;
  // Removed from here, it stays drawn while the page slides away.
  const [was, setWas] = useState(line);
  if (!was && line) setWas(line);
  const one = line ?? was;
  if (!list?.rows) return <ListWait title="" list={list} />;
  if (!one || organisation.status === 'suspended')
    return (
      <Screen title="" small middle>
        {one ? (
          <Alone title={pausedLine(organisation.name)} />
        ) : (
          <Alone
            icon="tips"
            title="We can’t find this purpose"
            body="It may be gone from your page."
          />
        )}
      </Screen>
    );
  return <OnePurpose organisation={organisation} list={list} line={one} />;
}

function OnePurpose({
  organisation,
  list,
  line,
}: Pick<InGiving, 'organisation'> & { list: Cats; line: CategoryRowProps }) {
  const router = useRouter();
  const { category, branchName, slugEditable } = line;
  const [saving, setSaving] = useState(false);
  const form = usePurposeForm({
    ...line,
    busy: saving,
    setBusy: setSaving,
    onSaved: (saved) => {
      line.onSaved(saved);
      // Read again: an earlier read, still on its way, would put the old list back.
      list.retry();
      buzz.done();
      say('Saved');
    },
  });
  const { busy, problem, go } = useRun();
  const [gone, setGone] = useState(false);
  // Once nothing holds the page any more.
  useEffect(() => {
    if (gone) router.back();
  }, [gone, router]);
  const branch =
    category.branchId === undefined
      ? null
      : (list.own ??
        list.addProps.branches?.find(({ id }) => id === category.branchId));
  const before = `…/${branch ? branch.slug : organisation.slug}/`;
  const { fields, form: refused } = form.told;
  const wrong = [fields['name'], fields['slug'], refused]
    .filter(Boolean)
    .join(' ');
  const remove = () =>
    askFirst(
      `Remove ${category.name}?`,
      'You can’t bring it back. Its codes open your main page, and past gifts stay in your records.',
      'Remove',
      () =>
        void go(async () => {
          const why = await removePurpose(line);
          if (why) return why;
          buzz.done();
          say('Removed');
          setGone(true);
          list.retry();
        }),
    );
  return (
    <EditPage
      title={category.name}
      changed={form.changed && !gone}
      busy={(saving || busy) && !gone}
      save={form.save}
      testID="giving-purpose"
    >
      <Section
        foot={
          wrong ||
          (slugEditable
            ? 'You can change the link until TipMe has checked you.'
            : 'The link stays, so printed codes keep working.')
        }
        bad={wrong !== ''}
      >
        <ListField
          label="Name"
          wrong={Boolean(fields['name'])}
          value={form.name}
          maxLength={40}
          autoComplete="off"
          editable={!saving}
          onChangeText={form.setName}
        />
        {slugEditable ? (
          <ListField
            {...LINK}
            label="Link"
            says="End of the link"
            hideLabel
            wrong={Boolean(fields['slug'])}
            lead={before}
            value={form.slug}
            editable={!saving}
            onChangeText={form.setSlug}
          />
        ) : (
          <ValueRow label="Link">{`${before}${category.slug}`}</ValueRow>
        )}
      </Section>
      <Pictures value={form.icon} onChange={form.setIcon} />
      <Section
        foot={form.showIt ? undefined : 'Its link opens your main page.'}
      >
        {[
          branchName && (
            <ValueRow key="at" label="Shows at">
              {branchName}
            </ValueRow>
          ),
          <ListSwitch
            key="show"
            label="Show it to people"
            value={form.showIt}
            disabled={saving}
            onChange={form.setShowIt}
          />,
        ].filter(Boolean)}
      </Section>
      <Section foot={problem} bad>
        <ListRow title="Remove" ink="bad" busy={busy} onPress={remove} />
      </Section>
    </EditPage>
  );
}

/** A new one, on its own sheet. */
export const NewPurpose = inGiving(
  'Add',
  ({ organisation }) => {
    const list = useCats();
    return list?.rows ? (
      <AddPurpose organisation={organisation} list={list} />
    ) : (
      <ListWait title="Add" list={list} rows={2} />
    );
  },
  { part: 'cats', rows: 2 },
);

function AddPurpose({
  organisation,
  list,
}: Pick<InGiving, 'organisation'> & { list: Cats }) {
  const navigation = useNavigation();
  const { addProps, showing, canAdd } = list;
  const { fixedBranch } = addProps;
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useState(
    organisation.plan === 'free' && showing >= GIVING_FREE_CATEGORY_LIMIT,
  );
  const form = useNewPurpose({
    ...addProps,
    organisation,
    busy,
    setBusy,
    onFull: () => setFull(true),
    onAdded: (added) => {
      addProps.onAdded(added);
      list.retry();
      buzz.done();
      say('Added');
      navigation.getParent()?.goBack();
    },
  });
  const paused = organisation.status === 'suspended';
  if (paused || !canAdd || closedOff(organisation, list) || full)
    return (
      <Screen title="Add" small middle testID="giving-purpose-new">
        {paused ? (
          <Alone title={pausedLine(organisation.name)} />
        ) : full ? (
          <Alone
            icon="tips"
            title={`Giving Free shows ${GIVING_FREE_CATEGORY_LIMIT}`}
            body="Hide or remove one first."
          />
        ) : (
          <Alone title="Your branch isn’t open to people who give, so you can’t add one now." />
        )}
      </Screen>
    );
  const { fields, form: refused } = form.told;
  const wrong = [fields['name'], fields['slug'], refused]
    .filter(Boolean)
    .join(' ');
  return (
    <Screen
      title="Add"
      small
      held={busy}
      testID="giving-purpose-new"
      act={{
        label: 'Add',
        main: true,
        disabled: busy,
        onPress: () => void form.add(),
      }}
    >
      <Section
        foot={
          wrong ||
          (organisation.status === 'pending'
            ? 'You can change the link until TipMe has checked you.'
            : 'The link can’t change later.')
        }
        bad={wrong !== ''}
      >
        <ListField
          label="Name"
          wrong={Boolean(fields['name'])}
          value={form.name}
          maxLength={40}
          autoComplete="off"
          placeholder="School fees"
          editable={!busy}
          onChangeText={form.setName}
        />
        <ListField
          {...LINK}
          label="Link"
          says="End of the link"
          hideLabel
          wrong={Boolean(fields['slug'])}
          lead={`…/${form.before}/`}
          value={form.slug}
          editable={!busy}
          onChangeText={form.setSlug}
        />
      </Section>
      <Pictures value={form.icon} onChange={form.setIcon} />
      {fixedBranch ? (
        <Section>
          <ValueRow label="Shows at">{fixedBranch.name}</ValueRow>
        </Section>
      ) : (
        form.places.length > 0 && (
          <Section foot={fields['branchId']} bad>
            <PullRow
              title="Shows at"
              options={[{ id: '', name: 'Every branch' }, ...form.places].map(
                ({ id, name }) => ({
                  label: name,
                  on: form.branchId === id,
                  onPress: () => form.setBranchId(id),
                }),
              )}
            />
          </Section>
        )
      )}
    </Screen>
  );
}

/** Its picture: one of the page's own, each on a round of its own. */
function Pictures({
  value,
  onChange,
}: {
  value: GivingIcon;
  onChange: (icon: GivingIcon) => void;
}) {
  const t = useTheme();
  return (
    <Section name="Picture">
      <View
        style={styles.pictures}
        accessibilityRole="radiogroup"
        accessibilityLabel="Picture"
      >
        {GIVING_ICONS.map((icon) => {
          const on = icon === value;
          return (
            <Press
              key={icon}
              accessibilityRole="radio"
              accessibilityLabel={PICTURES[icon]}
              accessibilityState={{ checked: on }}
              onPress={() => {
                if (!on) buzz.step();
                onChange(icon);
              }}
              style={[
                styles.ring,
                { borderColor: on ? t.link : 'transparent' },
              ]}
            >
              <View style={[styles.picture, { backgroundColor: t.tile }]}>
                <CategoryIcon icon={icon} color={t.cardInk} size={21} />
              </View>
            </Press>
          );
        })}
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({
  pictures: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 11,
  },
  ring: { padding: 2.5, borderWidth: 2.5, borderRadius: 26 },
  picture: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
