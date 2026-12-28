import { useState } from 'react';
import type { GivingBranchRow } from '@tipme/contracts';
import { useGivingBranches } from '@/app/dashboard/giving/sections/use-giving-branches';
import { useOnline } from '@/components/use-online';
import { suggestSlug } from '@/lib/business/setup-form';
import {
  addGivingBranch,
  closeGivingBranch,
  setGivingBranchesOn,
  updateGivingBranch,
} from '@/lib/giving/setup-api';
import { refusedBy, whyRefused } from '@/lib/redesign-giving-lists';
import { Field } from '~/ui/field';
import { Card, Pair, Panel, Problem, Row, SwitchRow } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import type { Opened } from './page';
import {
  Ask,
  HeldSheet,
  ListPanel,
  ListWait,
  Paused,
  SheetActs,
  useSheet,
  WithPro,
  type Busy,
} from './parts';

type Open =
  { kind: 'add' } | { kind: 'edit' | 'close'; branch: GivingBranchRow };

/**
 * Branches, each with its own page and codes. Part of Giving Pro. One can be added before people are asked
 * to choose; turning that off keeps every branch.
 */
export function GivingBranches({ organisation, page }: Opened) {
  const { onChange } = page;
  const list = useGivingBranches({ organisation, onChange }, { keep: true });
  const online = useOnline();
  const sheet = useSheet<Open>();
  const [turning, setTurning] = useState(false);
  const [problem, setProblem] = useState('');
  if (!list.pro)
    return (
      <Screen title="Branches" testID="giving-branches">
        <WithPro
          organisation={organisation}
          title="Branches come with Giving Pro"
        >
          Each branch gets its own page, its own codes, and someone to look
          after it.
        </WithPro>
      </Screen>
    );
  if (!list.rows)
    return (
      <Screen title="Branches" testID="giving-branches">
        <ListWait
          failed={list.rows === null}
          label="Loading your branches"
          onRetry={list.retry}
        />
      </Screen>
    );
  const paused = organisation.status === 'suspended';
  const branches = list.rows.filter((branch) => !branch.closed);
  const closed = list.rows.filter((branch) => branch.closed);
  const turn = async (on: boolean) => {
    setTurning(true);
    setProblem('');
    const result = await setGivingBranchesOn(organisation.id, on);
    setTurning(false);
    if (!result.ok) return setProblem(whyRefused(result));
    onChange(result.data);
    say('Saved');
  };
  const closeIt = async (branch: GivingBranchRow) => {
    const result = await closeGivingBranch(organisation.id, branch.id);
    if (!result.ok) return whyRefused(result);
    list.rowProps(branch).onSaved({ ...branch, closed: true });
    list.retry();
    sheet.close();
    say(`${branch.name} is closed`);
  };
  const open = sheet.what;
  return (
    <Screen
      title="Branches"
      testID="giving-branches"
      reads={[{ reload: async () => list.retry() }]}
    >
      {paused ? (
        <Paused what="change branches" name={organisation.name} />
      ) : (
        <Button
          label="Add a branch"
          icon="plus"
          kind="white"
          disabled={!online}
          onPress={() => sheet.show({ kind: 'add' })}
        />
      )}
      {list.rows.length === 0 ? (
        <Nothing title="No branches yet">
          Add one and it gets its own page and codes.
        </Nothing>
      ) : (
        <Panel>
          <SwitchRow
            first
            on="sheet"
            label="People choose a branch"
            small={
              organisation.branchesOn
                ? 'Each branch has its own page and codes'
                : 'Off. People see one page for the whole organisation, and your branches are kept'
            }
            value={organisation.branchesOn}
            busy={turning}
            disabled={paused}
            onChange={(on) => void turn(on)}
          />
          <Problem>{problem}</Problem>
        </Panel>
      )}
      {branches.length > 0 && (
        <ListPanel>
          {branches.map((branch, i) => (
            <Row
              key={branch.id}
              on="sheet"
              first={i === 0}
              title={branch.name}
              small={branch.city}
              onPress={
                paused ? undefined : () => sheet.show({ kind: 'edit', branch })
              }
            />
          ))}
        </ListPanel>
      )}
      {closed.length > 0 && (
        <ListPanel title="Closed">
          {closed.map((branch, i) => (
            <Row
              key={branch.id}
              on="sheet"
              first={i === 0}
              title={branch.name}
              small="Its page and codes open your main page"
            />
          ))}
        </ListPanel>
      )}
      <HeldSheet
        open={sheet.open}
        onClose={sheet.close}
        testID="giving-branch-sheet"
        title={
          !open
            ? ''
            : open.kind === 'add'
              ? 'Add a branch'
              : open.kind === 'edit'
                ? open.branch.name
                : `Close ${open.branch.name}?`
        }
      >
        {(busy) =>
          !open ? null : open.kind === 'close' ? (
            <Ask
              key={sheet.times}
              {...busy}
              yes="Close it"
              no="Keep it open"
              run={() => closeIt(open.branch)}
              onClose={sheet.close}
            >
              You can’t open it again. Its page and codes will open your main
              page, and its gifts stay in your records.
            </Ask>
          ) : (
            <Branch
              key={sheet.times}
              {...busy}
              organisation={organisation}
              branch={open.kind === 'edit' ? open.branch : null}
              address={
                open.kind === 'edit' ? list.rowProps(open.branch).path : ''
              }
              onCloseIt={(branch) => sheet.show({ kind: 'close', branch })}
              onSaved={(branch) => {
                if (open.kind === 'edit') list.rowProps(branch).onSaved(branch);
                // Read again: an earlier read, still on its way, would put the old list back.
                list.retry();
                sheet.close();
                say(open.kind === 'edit' ? 'Saved' : 'Added');
              }}
            />
          )
        }
      </HeldSheet>
    </Screen>
  );
}

/** A black card that says there is nothing here, and what to do. */
export function Nothing({
  title,
  children,
}: {
  title: string;
  children: string;
}) {
  const t = useTheme();
  return (
    <Card>
      <Txt kind="lead" color={t.cardInk}>
        {title}
      </Txt>
      <Txt kind="small" color={t.cardQuiet}>
        {children}
      </Txt>
    </Card>
  );
}

function Branch({
  organisation,
  branch,
  address,
  onSaved,
  onCloseIt,
  busy,
  setBusy,
}: Busy & {
  organisation: Opened['organisation'];
  /** Null: a new one. */
  branch: GivingBranchRow | null;
  /** Its page, once settled. */
  address: string;
  onSaved: (branch: GivingBranchRow) => void;
  onCloseIt: (branch: GivingBranchRow) => void;
}) {
  const [name, setName] = useState(branch?.name ?? '');
  const [city, setCity] = useState(branch?.city ?? '');
  const [slug, setSlug] = useState(branch?.slug ?? '');
  const [slugTyped, setSlugTyped] = useState(branch !== null);
  const [told, setTold] = useState<ReturnType<typeof refusedBy>>({
    fields: {},
    form: '',
  });
  const pending = organisation.status === 'pending';
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setTold({ fields: {}, form: '' });
    const result = branch
      ? await updateGivingBranch(organisation.id, branch.id, {
          name,
          city,
          ...(pending && slug !== branch.slug ? { slug } : {}),
        })
      : await addGivingBranch(organisation.id, { name, slug, city });
    setBusy(false);
    if (result.ok) return onSaved(result.data);
    setTold(
      refusedBy(result, {
        name: 'Enter a name, up to 60 characters.',
        city: 'Enter a city, up to 60 characters.',
        ...(slug || slugTyped || name.trim()
          ? { slug: 'Use up to 30 small letters, numbers and hyphens.' }
          : {}),
      }),
    );
  };
  return (
    <>
      <Field
        label="Name"
        value={name}
        maxLength={60}
        autoComplete="off"
        placeholder="Yaba"
        problem={told.fields['name']}
        onChangeText={(next) => {
          setName(next);
          if (!slugTyped) setSlug(suggestSlug(next, 30));
        }}
      />
      <Field
        label="City"
        value={city}
        maxLength={60}
        autoComplete="postal-address-locality"
        textContentType="addressCity"
        placeholder="Lagos"
        problem={told.fields['city']}
        onChangeText={setCity}
      />
      {!branch || pending ? (
        <Field
          label="Address"
          lead={`…/${organisation.slug}/`}
          value={slug}
          maxLength={30}
          autoCapitalize="none"
          autoCorrect={false}
          hint={
            pending
              ? 'You can change it until TipMe verifies you.'
              : 'It can’t change later, so printed codes keep working.'
          }
          problem={told.fields['slug']}
          onChangeText={(next) => {
            setSlugTyped(true);
            setSlug(next.toLowerCase());
          }}
        />
      ) : (
        <Pair label="Address" first>
          {address}
        </Pair>
      )}
      <Problem>{told.form}</Problem>
      <SheetActs>
        <Button
          label={branch ? 'Save' : 'Add it'}
          full
          busy={busy}
          onPress={() => void save()}
        />
        {branch && (
          <Button
            label="Close this branch"
            kind="quiet"
            full
            disabled={busy}
            onPress={() => onCloseIt(branch)}
          />
        )}
      </SheetActs>
    </>
  );
}
