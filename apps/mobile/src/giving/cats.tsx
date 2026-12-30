import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  GIVING_ICONS,
  type GivingIcon,
  type GivingOrganisationDetail,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce, GIVING_FREE_CATEGORY_LIMIT } from '@tipme/domain';
import {
  useGivingCategories,
  type CategoryRowProps,
} from '@/app/dashboard/giving/sections/use-giving-categories';
import { useOnline } from '@/components/use-online';
import { purposeNote, purposesLine } from '@/lib/redesign-giving-lists';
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
} from './parts';
import {
  erasePurpose,
  removePurpose,
  useNewPurpose,
  usePurposeForm,
} from './use-purpose-form';

type Open =
  { kind: 'add' | 'full' } | { kind: 'edit' | 'remove' | 'delete'; id: string };

const { icons: PICTURES } = GIVING_COPY.setup.categories;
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
  const remove = async (line: CategoryRowProps) => {
    const refused = await removePurpose(line);
    if (refused) return refused;
    gone('Removed');
  };
  const erase = async (line: CategoryRowProps) => {
    const done = await erasePurpose(line);
    if ('refused' in done) return done.refused;
    gone(done.said);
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
      onChangeText={onChange}
    />
  );
}

function Add(props: Parameters<typeof useNewPurpose>[0]) {
  const { organisation, fixedBranch, busy } = props;
  const form = useNewPurpose(props);
  const { places, told } = form;
  return (
    <>
      <Field
        label="Name"
        value={form.name}
        maxLength={40}
        autoComplete="off"
        placeholder="School fees"
        problem={told.fields['name']}
        onChangeText={form.setName}
      />
      <Address
        before={form.before}
        value={form.slug}
        hint={
          organisation.status === 'pending'
            ? 'You can change it until TipMe verifies you.'
            : 'It can’t change later, so printed codes keep working.'
        }
        problem={told.fields['slug']}
        onChange={form.setSlug}
      />
      <Pictures value={form.icon} onChange={form.setIcon} />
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
              value={form.branchId}
              onChange={form.setBranchId}
            />
            <Problem>{told.fields['branchId']}</Problem>
          </>
        )
      )}
      <Problem>{told.form}</Problem>
      <SheetActs>
        <Button
          label="Add it"
          full
          busy={busy}
          onPress={() => void form.add()}
        />
      </SheetActs>
    </>
  );
}

function Edit({
  branchName,
  slugOf,
  onRemove,
  ...props
}: Parameters<typeof usePurposeForm>[0] & {
  branchName: string | null;
  slugOf: string;
  onRemove: () => void;
}) {
  const { busy, slugEditable } = props;
  const form = usePurposeForm(props);
  const { told } = form;
  return (
    <>
      {branchName && <Soft>{`Only at ${branchName}`}</Soft>}
      <Field
        label="Name"
        value={form.name}
        maxLength={40}
        autoComplete="off"
        problem={told.fields['name']}
        onChangeText={form.setName}
      />
      {slugEditable && (
        <Address
          before={slugOf}
          value={form.slug}
          hint="You can change it until TipMe verifies you."
          problem={told.fields['slug']}
          onChange={form.setSlug}
        />
      )}
      <Pictures value={form.icon} onChange={form.setIcon} />
      <SwitchRow
        first
        on="sheet"
        label="Show it to people"
        small={
          form.showIt ? undefined : 'Hidden. Its link opens your main page.'
        }
        value={form.showIt}
        onChange={form.setShowIt}
      />
      <Problem>{told.form}</Problem>
      <SheetActs>
        <Button
          label="Save"
          full
          busy={busy}
          onPress={() => void form.save()}
        />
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
