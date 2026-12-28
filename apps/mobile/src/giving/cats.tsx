import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  GIVING_ICONS,
  type GivingBranchRow,
  type GivingCategoryRow,
  type GivingIcon,
  type GivingOrganisationDetail,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce, GIVING_FREE_CATEGORY_LIMIT } from '@tipme/domain';
import {
  useGivingCategories,
  type AddCategoryProps,
  type CategoryRowProps,
} from '@/app/dashboard/giving/sections/use-giving-categories';
import { useOnline } from '@/components/use-online';
import { suggestSlug } from '@/lib/business/setup-form';
import {
  addGivingCategory,
  archiveGivingCategory,
  deleteGivingCategory,
  updateGivingCategory,
} from '@/lib/giving/setup-api';
import {
  purposeNote,
  purposesLine,
  refusedBy,
  whyRefused,
} from '@/lib/redesign-giving-lists';
import { Field } from '~/ui/field';
import { Icon } from '~/ui/icon';
import { Problem, Row, SwitchRow } from '~/ui/parts';
import { Button, buzz, Press } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND, TAP, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Nothing } from './branches';
import { CategoryIcon, Picture } from './category-icon';
import { Select } from './choose';
import {
  Acted,
  Acts,
  Ask,
  Caption,
  Full,
  HeldSheet,
  ListPanel,
  ListWait,
  Paused,
  SheetActs,
  Soft,
  useSheet,
  type Busy,
} from './parts';

type Open =
  { kind: 'add' | 'full' } | { kind: 'edit' | 'remove' | 'delete'; id: string };

const { icons: PICTURES } = GIVING_COPY.setup.categories;
const NAME = 'Enter a name, up to 40 characters.';
const CLOSED =
  'Its branch isn’t open to people who give, so it can’t be shown.';
const ADDRESS = 'Use up to 30 small letters, numbers and hyphens.';
const FAILED = 'That didn’t go through. Please try again.';

/** What people give to: the purposes in the order givers see them. */
export function GivingCats({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const list = useGivingCategories(organisation, { keep: true });
  const online = useOnline();
  const sheet = useSheet<Open>();
  const [ordering, setOrdering] = useState(false);
  const [problem, setProblem] = useState('');
  const moving = useRef(false);
  if (!list.rows)
    return (
      <Screen title="What people give to" testID="giving-cats">
        <ListWait
          failed={list.rows === null}
          label="Loading what people give to"
          onRetry={list.retry}
        />
      </Screen>
    );
  const { branchAdmin, own, showing } = list;
  const paused = organisation.status === 'suspended';
  // A branch admin's own branch has to be open to people who give.
  const closedOff =
    branchAdmin && (!branchesInForce(organisation) || !own || own.closed);
  const mayAdd = list.canAdd && !paused && !closedOff;
  const lines = list
    .rowProps(list.live)
    // A branch admin can't change the organisation's own, so a hidden one is nothing to them.
    .filter(({ editable, category }) => editable || !category.hidden);
  const movable = lines.filter(({ editable }) => editable);
  const reordering = ordering && !paused && movable.length > 1;
  const old = list.rowProps(list.archived).filter(({ editable }) => editable);
  const open = sheet.what;
  const chosen =
    open && 'id' in open
      ? [...lines, ...old].find(({ category }) => category.id === open.id)
      : undefined;

  /** Read again after each change: an earlier read, still on its way, would put the old list back. */
  const changed = (words: string) => {
    setProblem('');
    list.retry();
    say(words);
  };
  const move = async (line: CategoryRowProps, way: -1 | 1) => {
    if (moving.current) return;
    moving.current = true;
    setProblem('');
    buzz.step();
    const { tone } = await line.onMove(way);
    moving.current = false;
    if (tone === 'error') return setProblem(FAILED);
    changed('Saved');
  };
  const gone = (words: string) => {
    sheet.close();
    changed(words);
  };
  const remove = async ({ category, onGone, onArchived }: CategoryRowProps) => {
    const result = await deleteGivingCategory(organisation.id, category.id);
    if (result.ok) onGone();
    else if (result.code !== 'GIVING_CATEGORY_HAS_GIFTS')
      return whyRefused(result);
    else {
      const kept = await archiveGivingCategory(organisation.id, category.id);
      if (!kept.ok) return whyRefused(kept);
      onArchived({ ...category, archived: true });
    }
    gone('Removed');
  };
  const erase = async ({ category, onGone }: CategoryRowProps) => {
    const result = await deleteGivingCategory(organisation.id, category.id);
    if (result.ok) onGone();
    else if (result.code !== 'GIVING_CATEGORY_HAS_GIFTS')
      return whyRefused(result);
    gone(result.ok ? 'Deleted' : 'It has gifts, so it stays in your records');
  };

  const row = (line: CategoryRowProps, i: number) => {
    const { category, editable, branchName, first, last } = line;
    const { id, name, icon } = category;
    // Under "Only at Yaba" there is no need to say it again.
    const note = purposeNote(category, branchAdmin ? null : branchName);
    if (editable && reordering)
      return (
        <Acted
          key={id}
          title={name}
          before={<Picture icon={icon} />}
          first={i === 0}
        >
          {([-1, 1] as const).map((way) => (
            <Move
              key={way}
              up={way < 0}
              label={`Move ${name} ${way < 0 ? 'up' : 'down'}`}
              disabled={way < 0 ? first : last}
              onPress={() => void move(line, way)}
            />
          ))}
        </Acted>
      );
    return (
      <Row
        key={id}
        on="sheet"
        first={i === 0}
        before={<Picture icon={icon} />}
        title={name}
        small={note || undefined}
        onPress={
          editable && !paused
            ? () => sheet.show({ kind: 'edit', id })
            : undefined
        }
      />
    );
  };
  const every = branchAdmin ? lines.filter(({ editable }) => !editable) : lines;

  return (
    <Screen
      title="What people give to"
      testID="giving-cats"
      reads={[{ reload: async () => list.retry() }]}
    >
      {paused ? (
        <Paused what="change this" name={organisation.name} />
      ) : (
        (mayAdd || movable.length > 1) && (
          <Acts top={false}>
            {mayAdd && (
              <Button
                label="Add a purpose"
                icon="plus"
                kind="white"
                disabled={!online}
                onPress={() =>
                  sheet.show({
                    kind:
                      organisation.plan === 'free' &&
                      showing >= GIVING_FREE_CATEGORY_LIMIT
                        ? 'full'
                        : 'add',
                  })
                }
              />
            )}
            {movable.length > 1 && (
              <Button
                label={reordering ? 'Done' : 'Reorder'}
                kind="ground"
                onPress={() => {
                  setProblem('');
                  setOrdering(!ordering);
                }}
              />
            )}
          </Acts>
        )
      )}
      <Caption>
        {purposesLine({ ...organisation, showing, at: own?.name })}
      </Caption>
      {problem !== '' && (
        <ListPanel>
          <Problem>{problem}</Problem>
        </ListPanel>
      )}
      {branchAdmin && movable.length > 0 && (
        <ListPanel title={`Only at ${own?.name ?? 'your branch'}`}>
          {movable.map(row)}
        </ListPanel>
      )}
      {every.length > 0 && (
        <ListPanel title={branchAdmin ? 'At every branch' : undefined}>
          {every.map(row)}
        </ListPanel>
      )}
      {branchAdmin && (
        <Caption>
          {`The owner and HQ admins look after these.${
            closedOff
              ? ' Your branch isn’t open to people who give, so you can’t add a purpose now.'
              : ''
          }`}
        </Caption>
      )}
      {lines.length === 0 && (
        <Nothing title="Nothing to give to yet">
          Add a purpose so people can choose it.
        </Nothing>
      )}
      {old.length > 0 && (
        <ListPanel title="Not used any more">
          {old.map(({ category: { id, name } }, i) => (
            <Acted
              key={id}
              first={i === 0}
              title={name}
              small="Any gifts to it are still in your records"
            >
              {!paused && (
                <Button
                  label="Delete"
                  hint={name}
                  kind="quiet"
                  small
                  onPress={() => sheet.show({ kind: 'delete', id })}
                />
              )}
            </Acted>
          ))}
        </ListPanel>
      )}
      <HeldSheet
        open={sheet.open}
        onClose={sheet.close}
        testID="giving-purpose-sheet"
        title={
          !open
            ? ''
            : open.kind === 'add'
              ? 'Add a purpose'
              : open.kind === 'full'
                ? `Giving Free shows ${GIVING_FREE_CATEGORY_LIMIT}`
                : open.kind === 'edit'
                  ? (chosen?.category.name ?? '')
                  : `${open.kind === 'remove' ? 'Remove' : 'Delete'} ${chosen?.category.name ?? 'it'}?`
        }
      >
        {(busy) =>
          !open ? null : open.kind === 'full' ? (
            <Full organisation={organisation} onClose={sheet.close}>
              Hide or remove one first, or get Giving Pro to show as many as you
              like.
            </Full>
          ) : open.kind === 'add' ? (
            <Add
              key={sheet.times}
              {...busy}
              {...list.addProps}
              organisation={organisation}
              onFull={() => sheet.show({ kind: 'full' })}
              onAdded={(added) => {
                list.addProps.onAdded(added);
                gone('Added');
              }}
            />
          ) : !chosen ? null : open.kind === 'edit' ? (
            <Edit
              key={sheet.times}
              {...busy}
              {...chosen}
              slugOf={organisation.slug}
              onRemove={() => sheet.show({ kind: 'remove', id: open.id })}
              onSaved={(saved) => {
                chosen.onSaved(saved);
                gone('Saved');
              }}
            />
          ) : (
            <Ask
              key={sheet.times}
              {...busy}
              yes={open.kind === 'remove' ? 'Remove it' : 'Delete it'}
              no="Keep it"
              run={() =>
                open.kind === 'remove' ? remove(chosen) : erase(chosen)
              }
              onClose={sheet.close}
            >
              {open.kind === 'remove'
                ? 'People stop seeing it, and you can’t bring it back. Any gifts to it stay in your records. To bring it back later, hide it instead.'
                : 'This works only if it never had a gift. You can’t undo it.'}
            </Ask>
          )
        }
      </HeldSheet>
    </Screen>
  );
}

function Move({
  up,
  label,
  disabled,
  onPress,
}: {
  up: boolean;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Press
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.move,
        {
          backgroundColor: t.sheetTile,
          opacity: disabled ? 0.4 : 1,
          transform: [{ rotate: up ? '-90deg' : '90deg' }],
        },
      ]}
    >
      <Icon name="chev" size={18} color={t.sheetInk} />
    </Press>
  );
}

function Pictures({
  value,
  onChange,
}: {
  value: GivingIcon;
  onChange: (icon: GivingIcon) => void;
}) {
  const t = useTheme();
  return (
    <View
      style={styles.pictures}
      accessibilityRole="radiogroup"
      accessibilityLabel="Picture"
    >
      <Txt kind="small" weight={600} color={t.sheetInk}>
        Picture
      </Txt>
      <View style={styles.grid}>
        {GIVING_ICONS.map((icon) => {
          const on = icon === value;
          return (
            <Press
              key={icon}
              accessibilityRole="radio"
              accessibilityLabel={PICTURES[icon]}
              accessibilityState={{ checked: on }}
              onPress={() => {
                buzz.step();
                onChange(icon);
              }}
              style={[
                styles.picture,
                { backgroundColor: on ? BRAND.purple : t.sheetTile },
              ]}
            >
              <CategoryIcon
                icon={icon}
                color={on ? BRAND.white : t.sheetInk}
                size={24}
              />
            </Press>
          );
        })}
      </View>
    </View>
  );
}

type Told = ReturnType<typeof refusedBy>;
const NOTHING: Told = { fields: {}, form: '' };

function Address({
  before,
  value,
  hint,
  problem,
  onChange,
}: {
  before: string;
  value: string;
  hint: string;
  problem?: string;
  onChange: (next: string) => void;
}) {
  return (
    <Field
      label="Address"
      lead={`…/${before}/`}
      value={value}
      maxLength={30}
      autoCapitalize="none"
      autoCorrect={false}
      hint={hint}
      problem={problem}
      onChangeText={(next) => onChange(next.toLowerCase())}
    />
  );
}

function Add({
  organisation,
  branches,
  fixedBranch,
  onAdded,
  onFull,
  busy,
  setBusy,
}: Busy &
  Pick<AddCategoryProps, 'branches' | 'fixedBranch' | 'onAdded'> & {
    organisation: GivingOrganisationDetail;
    onFull: () => void;
  }) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTyped, setSlugTyped] = useState(false);
  const [icon, setIcon] = useState<GivingIcon>('heart');
  const [branchId, setBranchId] = useState(fixedBranch?.id ?? '');
  const [told, setTold] = useState(NOTHING);
  const places = (branches ?? []).filter((branch) => !branch.closed);
  const at: GivingBranchRow | undefined =
    fixedBranch ?? places.find((branch) => branch.id === branchId);
  const add = async () => {
    if (busy) return;
    setBusy(true);
    setTold(NOTHING);
    const result = await addGivingCategory(organisation.id, {
      name,
      slug,
      icon,
      ...(branchId ? { branchId } : {}),
    });
    setBusy(false);
    if (result.ok) return onAdded(result.data);
    if (result.code === 'GIVING_CATEGORY_LIMIT') return onFull();
    const next = refusedBy(result, {
      name: NAME,
      // Empty with the name: that is said once, beside the name.
      ...(slug || slugTyped || name.trim() ? { slug: ADDRESS } : {}),
      branchId: 'That branch isn’t open, so nothing can be added to it.',
    });
    setTold(
      // One branch, or none to choose: there is no field to say it beside.
      next.fields['branchId'] && !places.length
        ? { fields: {}, form: next.fields['branchId'] }
        : next,
    );
  };
  return (
    <>
      <Field
        label="Name"
        value={name}
        maxLength={40}
        autoComplete="off"
        placeholder="School fees"
        problem={told.fields['name']}
        onChangeText={(next) => {
          setName(next);
          if (!slugTyped) setSlug(suggestSlug(next, 30));
        }}
      />
      <Address
        before={at ? at.slug : organisation.slug}
        value={slug}
        hint={
          organisation.status === 'pending'
            ? 'You can change it until TipMe verifies you.'
            : 'It can’t change later, so printed codes keep working.'
        }
        problem={told.fields['slug']}
        onChange={(next) => {
          setSlugTyped(true);
          setSlug(next);
        }}
      />
      <Pictures value={icon} onChange={setIcon} />
      {fixedBranch ? (
        <Soft>{`It shows only at ${fixedBranch.name}.`}</Soft>
      ) : (
        places.length > 0 && (
          <>
            <Select
              label="Where it shows"
              options={[
                { id: '', label: 'Everywhere' },
                ...places.map((branch) => ({
                  id: branch.id,
                  label: `Only at ${branch.name}`,
                })),
              ]}
              value={branchId}
              onChange={setBranchId}
            />
            <Problem>{told.fields['branchId']}</Problem>
          </>
        )
      )}
      <Problem>{told.form}</Problem>
      <SheetActs>
        <Button label="Add it" full busy={busy} onPress={() => void add()} />
      </SheetActs>
    </>
  );
}

function Edit({
  organisationId,
  category,
  branchName,
  slugEditable,
  slugOf,
  onSaved,
  onRemove,
  busy,
  setBusy,
}: Busy &
  Pick<
    CategoryRowProps,
    'organisationId' | 'category' | 'branchName' | 'slugEditable'
  > & {
    slugOf: string;
    onSaved: (row: GivingCategoryRow) => void;
    onRemove: () => void;
  }) {
  const [name, setName] = useState(category.name);
  const [slug, setSlug] = useState(category.slug);
  const [icon, setIcon] = useState(category.icon);
  const [showIt, setShowIt] = useState(!category.hidden);
  const [told, setTold] = useState(NOTHING);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setTold(NOTHING);
    const result = await updateGivingCategory(organisationId, category.id, {
      name,
      icon,
      ...(showIt === category.hidden ? { hidden: !showIt } : {}),
      ...(slugEditable && slug !== category.slug ? { slug } : {}),
    });
    setBusy(false);
    if (result.ok) return onSaved(result.data);
    const next = refusedBy(result, {
      name: NAME,
      slug: ADDRESS,
      branchId: CLOSED,
    });
    setTold(
      next.fields['branchId'] ||
        (category.branchId && result.code === 'GIVING_PRO_REQUIRED')
        ? { fields: {}, form: CLOSED }
        : next,
    );
  };
  return (
    <>
      {branchName && <Soft>{`Only at ${branchName}`}</Soft>}
      <Field
        label="Name"
        value={name}
        maxLength={40}
        autoComplete="off"
        problem={told.fields['name']}
        onChangeText={setName}
      />
      {slugEditable && (
        <Address
          before={slugOf}
          value={slug}
          hint="You can change it until TipMe verifies you."
          problem={told.fields['slug']}
          onChange={setSlug}
        />
      )}
      <Pictures value={icon} onChange={setIcon} />
      <SwitchRow
        first
        on="sheet"
        label="Show it to people"
        small={showIt ? undefined : 'Hidden. Its link opens your main page.'}
        value={showIt}
        onChange={setShowIt}
      />
      <Problem>{told.form}</Problem>
      <SheetActs>
        <Button label="Save" full busy={busy} onPress={() => void save()} />
        <Button
          label="Remove it"
          kind="quiet"
          full
          disabled={busy}
          onPress={onRemove}
        />
      </SheetActs>
    </>
  );
}

const styles = StyleSheet.create({
  move: {
    width: TAP,
    height: TAP,
    borderRadius: TAP / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pictures: { marginTop: 16, marginBottom: 8, gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  picture: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
