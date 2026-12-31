import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GivingOrganisationDetail, GivingPro } from '@tipme/contracts';
import {
  useKeepChooser,
  usePausedCount,
} from '@/app/dashboard/giving/sections/use-plan';
import {
  useOnce,
  useShowing,
} from '@/components/dashboard-redesign/giving-reads';
import { listGivingAdmins } from '@/lib/giving/setup-api';
import { longDateOf } from '@/lib/lagos-time';
import {
  keptLongest,
  planLine,
  planUse,
  refusalWords,
  UNCONFIRMED,
} from '@/lib/redesign-giving-running';
import { EditPage } from '~/page/edit';
import { Icon } from '~/ui/icon';
import { ListPick, ListRow, Section, ValueRow } from '~/ui/list';
import { LoadFailed, Notice, Problem, RowBones } from '~/ui/parts';
import { buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { inGiving, type InGiving } from './place';
import { usePlanPage } from './use-plan-page';

const ENDS = 'If Giving Pro ends';
/** What a plan is used for, in the order `planUse` counts it. */
const USES = ['What people give to', 'People'];

/**
 * The owner's plan: what it is, until when, and how much of it is used. The app doesn't sell Giving Pro
 * (ADR-0019), so a payment made on the website is followed here and none is started.
 */
export const Plan = inGiving('Plan', Drawn, { part: 'plan', rows: 2 });

function Drawn({ organisation, page }: InGiving) {
  const t = useTheme();
  const { model, visits, waiting, unconfirmed } = usePlanPage(
    organisation,
    page.onChange,
  );
  const { state, view, read, line } = model;
  const { id } = organisation;
  // Read again on the way back to it: purposes and people change in other parts.
  const showing = useShowing(organisation, `plan ${visits}`, true);
  const team = useOnce(
    `${id} ${visits}`,
    () => listGivingAdmins(id),
    (rows) => rows,
  );
  if (!state || !view)
    return (
      <Screen title="Plan" small>
        {state === null ? (
          <LoadFailed onRetry={async () => void (await read())} />
        ) : (
          <Section>
            <RowBones rows={2} label="Loading your plan" />
          </Section>
        )}
      </Screen>
    );
  const pro = state.plan === 'pro';
  const runs = view.kind === 'pro' || view.kind === 'grace';
  const until =
    view.kind === 'grace' ? null : (state.next ?? state.period)?.endsAt;
  return (
    <Screen
      title="Plan"
      small
      testID="giving-plan"
      reads={[{ reload: async () => void (await read()) }]}
    >
      <View style={styles.top}>
        <Icon name="star" size={40} color={t.link} />
        <Txt kind="lead" color={t.ink} center accessibilityRole="header">
          {pro ? 'Giving Pro' : 'Giving Free'}
        </Txt>
        {pro ? (
          until && (
            <Txt kind="small" color={t.cardQuiet} center>
              {`Until ${longDateOf(until)}`}
            </Txt>
          )
        ) : (
          <Free organisation={organisation} state={state} />
        )}
      </View>
      {waiting && (
        <Waiting pro={pro} read={read} problem={refusalWords(line)} />
      )}
      {unconfirmed && <Notice body={UNCONFIRMED} />}
      {view.kind === 'grace' && (
        <Notice body={planLine(state, null, undefined, false)} />
      )}
      <Section>
        {planUse(state.plan, showing, team).map(({ used, limit }, i) => (
          <ValueRow key={USES[i]} label={USES[i]!}>
            {used === null
              ? ''
              : limit === null
                ? `${used}, no limit`
                : `${used} of ${limit}`}
          </ValueRow>
        ))}
      </Section>
      {runs && (
        <Section>
          <ListRow title={ENDS} href="/dashboard/giving/page/plan/ends" />
        </Section>
      )}
    </Screen>
  );
}

function Free({
  organisation,
  state,
}: {
  organisation: GivingOrganisationDetail;
  state: GivingPro;
}) {
  const t = useTheme();
  return (
    <Txt kind="small" color={t.cardQuiet} center>
      {state.lapsedAt ? (
        <Lapsed id={organisation.id} state={state} />
      ) : (
        planLine(state, null, undefined, false)
      )}
    </Txt>
  );
}
/** After it ended: how much is put away, once that is read. */
const Lapsed = ({ id, state }: { id: string; state: GivingPro }) =>
  planLine(state, usePausedCount(id), undefined, false);

/** A payment not confirmed yet: nothing to pay a second time. */
function Waiting({
  pro,
  read,
  problem,
}: {
  pro: boolean;
  read: () => Promise<boolean>;
  problem: string;
}) {
  const [said, setSaid] = useState('');
  const check = async () => {
    setSaid('Checking…');
    setSaid(
      (await read()) ? 'Still waiting.' : 'We couldn’t check. Try again.',
    );
  };
  return (
    <>
      <Notice
        title="We’re waiting for your payment"
        body={[
          pro
            ? 'Your next month is added as soon as it lands.'
            : 'Giving Pro starts as soon as it lands.',
          'You don’t need to pay again.',
          said,
        ]
          .filter(Boolean)
          .join(' ')}
        action={{ label: 'Check again', onPress: () => void check() }}
      />
      <Problem>{problem}</Problem>
    </>
  );
}

/** What stays and what is put away once Giving Pro ends, and choosing it where there is a choice. */
export const PlanEnds = inGiving(ENDS, Ends, { part: 'plan' });

function Ends({ organisation, page }: InGiving) {
  const t = useTheme();
  const { model } = usePlanPage(organisation, page.onChange);
  const chooser = useKeepChooser(organisation.id);
  const { keep, choices, picked, adminId, busy, line } = chooser;
  const { state } = model;
  if (!keep || !choices || state === undefined)
    return (
      <Screen title={ENDS} small>
        {keep === null ? (
          <LoadFailed onRetry={chooser.read} />
        ) : (
          <Section>
            <RowBones rows={4} label="Loading what stays" />
          </Section>
        )}
      </Screen>
    );
  // Another month waits after this one: its last days aren't known yet.
  const last = state && !state.next ? state.period?.graceEndsAt : null;
  const longest = keptLongest(keep.admins);
  const admin = adminId ?? longest;
  const stays = (words: string, yes: boolean) => (
    <ListRow
      key={words}
      title={words}
      before={
        <Icon
          name={yes ? 'check' : 'x'}
          size={17}
          width={3}
          color={yes ? t.good : t.cardQuiet}
        />
      }
    />
  );
  const told: ReactNode = (
    <>
      <View style={styles.told}>
        <Txt color={t.ink}>
          {`You go back to Giving Free ${
            last
              ? `after ${longDateOf(last).replace(/ \d{4}$/, '')}`
              : 'when it ends'
          }. Your links, codes and past gifts stay.`}
        </Txt>
      </View>
      <Section>
        {[
          !choices.categories && stays('All your purposes stay', true),
          keep.admins.length > 0 &&
            stays(
              choices.admins
                ? 'One HQ admin can still get in'
                : 'Your HQ admin can still get in',
              true,
            ),
          stays('Branch admins, Finance and Viewers can’t', false),
          stays('Purposes at one branch are put away', false),
        ].filter(Boolean)}
      </Section>
    </>
  );
  if (!choices.categories && !choices.admins)
    return (
      <Screen title={ENDS} small testID="giving-plan-ends">
        {told}
      </Screen>
    );
  const was = keep.keep;
  const same =
    was.categoryIds.length === picked.length &&
    was.categoryIds.every((one) => picked.includes(one));
  return (
    <EditPage
      title={ENDS}
      changed={!same || adminId !== was.adminId}
      busy={busy}
      save={async () => {
        const saved = await chooser.save();
        if (saved) {
          buzz.done();
          say('Saved');
        }
        return saved;
      }}
      testID="giving-plan-ends"
    >
      {told}
      <Problem>{line.tone === 'error' ? line.text : null}</Problem>
      {choices.categories && (
        <Section
          name="Purposes that stay"
          end={`${picked.length} of ${keep.limit} chosen`}
          foot={
            !keep.categoriesChosen && same
              ? 'The ones with the most gifts, unless you choose.'
              : 'Any you leave out are filled by the ones with the most gifts.'
          }
        >
          {keep.categories.map((one) => {
            const on = picked.includes(one.id);
            return (
              <ListRow
                key={one.id}
                title={one.name}
                small={`${one.giftsLast90Days.toLocaleString('en-NG')} ${one.giftsLast90Days === 1 ? 'gift' : 'gifts'} in 90 days`}
                role="checkbox"
                selected={on}
                disabled={busy || (!on && picked.length >= keep.limit)}
                onPress={() => {
                  buzz.step();
                  chooser.tick(one.id);
                }}
                end={
                  on && <Icon name="check" color={t.link} size={17} width={3} />
                }
              />
            );
          })}
        </Section>
      )}
      {choices.admins && (
        <ListPick
          name="The HQ admin who stays"
          options={keep.admins.map(({ adminId: id, name }) => ({
            id,
            label: name,
            small: id === longest ? 'Here longest' : undefined,
          }))}
          value={admin}
          onChange={chooser.setAdminId}
        />
      )}
    </EditPage>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 2, marginTop: 12, marginBottom: 20 },
  told: { marginHorizontal: 4, marginBottom: 16 },
});
