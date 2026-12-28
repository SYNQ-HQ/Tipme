import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import type { GivingOrganisationDetail, GivingPro } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  useGivingPlan,
  useKeepChooser,
  usePausedCount,
} from '@/app/dashboard/giving/sections/use-plan';
import {
  useOnce,
  useShowing,
} from '@/components/dashboard-redesign/giving-reads';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import {
  keepChoices,
  paidUntil,
  type GivingPlanView,
} from '@/lib/giving/pro-plan';
import { listGivingAdmins, loadGivingKeep } from '@/lib/giving/setup-api';
import { unfinishedCheckout } from '@/lib/pro-buy';
import {
  buyWords,
  keptLongest,
  landed,
  PLAN_PERKS,
  planLine,
  planUse,
  refusalWords,
  UNCONFIRMED,
} from '@/lib/redesign-giving-running';
import { Priced } from '~/business/parts';
import { openOutside } from '~/native/leave';
import { PRO_BUYING } from '~/pro/buying';
import { Icon } from '~/ui/icon';
import {
  Bones,
  Card,
  Choices,
  LoadFailed,
  Panel,
  Problem,
  Row,
} from '~/ui/parts';
import { Button, buzz, Press } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Sheet } from '~/ui/sheet';
import { BRAND, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { useVisits, type Opened } from './page';
import {
  Acts,
  Caption,
  ListPanel,
  SheetActs,
  Soft,
  Strong,
  useSheet,
} from './parts';

const WORDS = GIVING_COPY.setup.plan;

/**
 * The owner's plan: what it is and until when, one month at a time, and what happens when it ends. The
 * payment itself is on the payment page.
 */
export function GivingPlan({ organisation, page }: Opened) {
  const model = useGivingPlan(organisation, page.onChange, { keep: true });
  const { state, view, read, busy } = model;
  const visits = useVisits(() => void read());
  const waiting = view?.kind === 'confirming';

  /** What was paid for when a payment was first waited for, and whether it still is. */
  const [since, setSince] = useState<{
    until: string | null;
    open: boolean;
  } | null>(null);
  if (state && waiting && !since?.open)
    setSince({ until: paidUntil(state), open: true });
  if (state && !waiting && since?.open) setSince({ ...since, open: false });
  const unconfirmed =
    !waiting && since !== null && state != null && !landed(since.until, state);

  // A payment is made on another page, often in a bank's app: look again on the way back, so a month
  // already paid for isn't offered again. Not while one is being opened: it would be taken for a payment
  // waited for.
  useEffect(() => {
    if (busy) return;
    const watch = AppState.addEventListener('change', (now) => {
      if (now === 'active') void read();
    });
    return () => watch.remove();
  }, [busy, read]);
  const waited = useRef(false);
  useEffect(() => {
    if (!view) return;
    if (waited.current && !waiting && !unconfirmed) {
      buzz.done();
      say('Giving Pro is on');
    }
    waited.current = waiting;
  }, [view, waiting, unconfirmed]);

  return (
    <Screen
      title="Plan"
      testID="giving-plan"
      reads={[{ reload: async () => void (await read()) }]}
    >
      {!state || !view ? (
        state === undefined ? (
          <Panel>
            <Bones
              heights={[32, 60, 44]}
              label="Loading your plan"
              on="sheet"
            />
          </Panel>
        ) : (
          <LoadFailed onRetry={async () => void (await read())} />
        )
      ) : (
        <>
          {waiting && <Waiting state={state} read={read} line={model.line} />}
          <Now organisation={organisation} state={state} visits={visits} />
          <Buy
            organisation={organisation}
            state={state}
            view={view}
            model={model}
            problem={model.line || (unconfirmed ? UNCONFIRMED : '')}
          />
          {(view.kind === 'pro' || view.kind === 'grace') && (
            <Ends id={organisation.id} />
          )}
        </>
      )}
    </Screen>
  );
}

function Now({
  organisation,
  state,
  visits,
}: {
  organisation: GivingOrganisationDetail;
  state: GivingPro;
  visits: number;
}) {
  const t = useTheme();
  const { id } = organisation;
  // Read again on the way back to it: purposes and people change in other parts.
  const showing = useShowing(organisation, `plan ${visits}`, true);
  const team = useOnce(
    `${id} ${visits}`,
    () => listGivingAdmins(id),
    (rows) => rows,
  );
  return (
    <Card label="Your plan now">
      <Txt kind="lead" color={t.cardInk}>
        {state.plan === 'pro' ? 'Giving Pro' : 'Giving Free'}
      </Txt>
      {state.lapsedAt && state.plan === 'free' ? (
        <Lapsed id={id} state={state} />
      ) : (
        <Txt kind="small" color={t.cardQuiet}>
          {planLine(state, null)}
        </Txt>
      )}
      <View style={styles.uses}>
        {planUse(state.plan, showing, team).map(({ label, used, limit }) => (
          <View
            key={label}
            accessible
            accessibilityLabel={`${label}: ${used ?? 'not loaded'}${limit === null ? ', no limit' : ` of ${limit}`}`}
          >
            <View style={styles.use}>
              <Txt kind="small" color={t.cardInk} style={styles.grow}>
                {label}
              </Txt>
              <Txt weight={700} color={t.cardInk}>
                {used ?? ''}
                <Txt kind="tiny" color={t.cardQuiet}>
                  {limit === null ? ' no limit' : ` of ${limit}`}
                </Txt>
              </Txt>
            </View>
            {limit !== null && (
              <View style={[styles.track, { backgroundColor: t.cardLine }]}>
                <View
                  style={[
                    styles.fill,
                    { width: `${((used ?? 0) / limit) * 100}%` },
                  ]}
                />
              </View>
            )}
          </View>
        ))}
      </View>
    </Card>
  );
}

/** After it ended: how much is put away, once that is read. */
function Lapsed({ id, state }: { id: string; state: GivingPro }) {
  const t = useTheme();
  return (
    <Txt kind="small" color={t.cardQuiet}>
      {planLine(state, usePausedCount(id))}
    </Txt>
  );
}

/** A payment not confirmed yet: nothing to buy a second time. */
function Waiting({
  state,
  read,
  line,
}: {
  state: GivingPro;
  read: () => Promise<boolean>;
  line: string;
}) {
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const resume = unfinishedCheckout(state.openPurchase);
  const check = async () => {
    setBusy(true);
    setSaid('');
    const ok = await read();
    setBusy(false);
    setSaid(ok ? 'Still waiting.' : 'We couldn’t check. Try again.');
  };
  return (
    <Panel title="We’re waiting for your payment">
      <Soft>
        {`${
          state.plan === 'pro'
            ? 'Your next month is added as soon as it lands.'
            : 'Giving Pro starts as soon as it lands.'
        } You don’t need to pay again.`}
      </Soft>
      <Problem>{refusalWords(line)}</Problem>
      <Acts>
        {resume && (
          <Button
            label="Go back to paying"
            kind="purple"
            onPress={() => void openOutside(resume)}
          />
        )}
        <Button
          label="Check again"
          kind="quiet"
          disabled={!online}
          busy={busy}
          onPress={() => void check()}
        />
      </Acts>
      <View accessibilityLiveRegion="polite">
        {said !== '' && <Soft>{said}</Soft>}
      </View>
    </Panel>
  );
}

function Buy({
  organisation,
  state,
  view,
  model: { busy, buy },
  problem,
}: {
  organisation: GivingOrganisationDetail;
  state: GivingPro;
  view: GivingPlanView;
  model: ReturnType<typeof useGivingPlan>;
  problem: string;
}) {
  const t = useTheme();
  const online = useOnline();
  if (view.kind === 'confirming' || PRO_BUYING === 'off') return null;
  const pro = state.plan === 'pro';
  const month = view.kind === 'pro' || view.kind === 'grace';
  // The next month is paid already.
  if (month && view.nextEndsAt) return null;
  const price = view.kind === 'not_for_sale' ? null : view.priceMinor;
  const open = month ? view.renewable : view.kind === 'for_sale';
  const again = pro || state.lapsedAt !== null;
  if (month && !open)
    return (
      <>
        <Caption>{buyWords('pro', organisation)}</Caption>
        {problem !== '' && (
          <Panel>
            <Problem>{refusalWords(problem)}</Problem>
          </Panel>
        )}
      </>
    );
  return (
    <Panel title={pro ? 'Renew for another month' : 'Giving Pro'}>
      {price ? (
        <Txt kind="big" color={t.sheetInk} style={styles.price}>
          <Priced of={formatNaira(price)} />
          <Txt kind="small" color={t.sheetQuiet}>
            {' a month'}
          </Txt>
        </Txt>
      ) : (
        <Soft>
          <Strong>It isn’t on sale yet.</Strong>
          {' This is what it adds.'}
        </Soft>
      )}
      <Problem>{refusalWords(problem)}</Problem>
      {price && open ? (
        <>
          <Button
            label={
              busy
                ? WORDS.starting
                : again
                  ? 'Renew Giving Pro'
                  : 'Get Giving Pro'
            }
            kind="purple"
            full
            disabled={!online}
            busy={busy}
            onPress={() => {
              void buy(price);
            }}
            style={styles.buy}
          />
          <Soft>
            Card or bank transfer. It’s never taken from gifts, and it doesn’t
            renew by itself.
          </Soft>
        </>
      ) : (
        price && <Soft>{buyWords('free', organisation)}</Soft>
      )}
      {!pro && (
        <View style={styles.perks}>
          {PLAN_PERKS.map(({ title, small }) => (
            <View key={title} style={styles.perk} accessible>
              <Icon name="check" size={20} color={t.sheetLink} />
              <View style={styles.grow}>
                <Txt weight={600} color={t.sheetInk}>
                  {title}
                </Txt>
                <Txt kind="tiny" color={t.sheetQuiet}>
                  {small}
                </Txt>
              </View>
            </View>
          ))}
        </View>
      )}
    </Panel>
  );
}

function Ends({ id }: { id: string }) {
  const sheet = useSheet<true>();
  const chooses = useOnce(
    id,
    () => loadGivingKeep(id),
    (keep) => {
      const { categories, admins } = keepChoices(keep);
      return categories || admins;
    },
  );
  return (
    <>
      <ListPanel>
        <Row
          first
          on="sheet"
          title="If Giving Pro ends"
          small={chooses ? 'Choose what stays' : 'What happens then'}
          onPress={() => sheet.show(true)}
        />
      </ListPanel>
      {sheet.what && (
        <Keep
          key={sheet.times}
          id={id}
          open={sheet.open}
          onClose={sheet.close}
          onSaved={() => {
            sheet.close();
            say('Saved. This is what stays if Giving Pro ends');
          }}
        />
      )}
    </>
  );
}

function Keep({
  id,
  open,
  onClose,
  onSaved,
}: {
  id: string;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTheme();
  const online = useOnline();
  const chooser = useKeepChooser(id);
  const { keep, choices, picked, adminId, busy, line } = chooser;
  const start = keep?.keep.categoryIds;
  const untouched =
    start?.length === picked.length &&
    start.every((one) => picked.includes(one));
  const longest = keep ? keptLongest(keep.admins) : null;
  return (
    <Sheet
      open={open}
      title="If Giving Pro ends"
      busy={busy}
      onClose={onClose}
      testID="giving-keep"
    >
      <Soft>
        You go back to Giving Free. Branch admins, Finance and Viewers can’t get
        in, and purposes at one branch are put away. Your links and codes still
        work, and past gifts are kept. Renew and everything comes back.
      </Soft>
      {keep === undefined ? (
        <Bones heights={[48, 48]} label="Loading what stays" on="sheet" />
      ) : !keep || !choices ? (
        <>
          <Problem>{WORDS.keepLoadFailed}</Problem>
          <SheetActs>
            <Button
              label="Try again"
              full
              onPress={() => void chooser.read()}
            />
          </SheetActs>
        </>
      ) : !choices.categories && !choices.admins ? (
        <>
          <Soft>
            <Strong>All your purposes and your HQ admin stay.</Strong>
            {' They fit Giving Free.'}
          </Soft>
          <SheetActs>
            <Button label="Done" full onPress={onClose} />
          </SheetActs>
        </>
      ) : (
        <>
          {choices.categories ? (
            <>
              <Txt
                kind="strong"
                color={t.sheetInk}
                style={styles.legend}
              >{`Purposes that stay, up to ${keep.limit}`}</Txt>
              {keep.categories.map((one) => (
                <Tick
                  key={one.id}
                  label={one.name}
                  small={`${one.giftsLast90Days.toLocaleString('en-NG')} ${one.giftsLast90Days === 1 ? 'gift' : 'gifts'} in 90 days`}
                  on={picked.includes(one.id)}
                  disabled={
                    !picked.includes(one.id) && picked.length >= keep.limit
                  }
                  onPress={() => chooser.tick(one.id)}
                />
              ))}
              <Txt
                weight={700}
                color={t.sheetInk}
                accessibilityLiveRegion="polite"
              >
                {`${picked.length} of ${keep.limit} chosen`}
              </Txt>
              <Soft>
                {!keep.categoriesChosen && untouched
                  ? 'You haven’t chosen yet, so these are the ones with the most gifts. If you don’t, it’s worked out again when Giving Pro ends.'
                  : 'Any you leave out are filled by the ones with the most gifts.'}
              </Soft>
            </>
          ) : (
            <Soft>
              <Strong>All your purposes stay.</Strong>
            </Soft>
          )}
          {choices.admins && (
            <View style={styles.legend}>
              <Choices
                label="The HQ admin who stays"
                options={keep.admins.map((admin) => ({
                  id: admin.adminId,
                  label: admin.name,
                  small: admin.adminId === longest ? 'Here longest' : undefined,
                }))}
                value={adminId ?? longest ?? ''}
                onChange={chooser.setAdminId}
              />
              <Soft>Any others can’t get in until you renew.</Soft>
            </View>
          )}
          <Problem>{line.tone === 'error' ? line.text : null}</Problem>
          <SheetActs>
            <Button
              label="Save"
              full
              busy={busy}
              disabled={!online}
              onPress={() =>
                void chooser.save().then((saved) => saved && onSaved())
              }
            />
          </SheetActs>
        </>
      )}
    </Sheet>
  );
}

/** One of several that may stay: the phone's kit has single choices only. */
function Tick({
  label,
  small,
  on,
  disabled,
  onPress,
}: {
  label: string;
  small: string;
  on: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Press
      give={1}
      accessibilityRole="checkbox"
      accessibilityLabel={`${label}. ${small}`}
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={() => {
        buzz.step();
        onPress();
      }}
      style={[styles.tick, { opacity: disabled ? 0.5 : 1 }]}
    >
      <View
        style={[
          styles.box,
          on
            ? { backgroundColor: BRAND.purple, borderColor: BRAND.purple }
            : { borderColor: '#8b8596' },
        ]}
      >
        {on && <Icon name="check" size={16} color={BRAND.white} />}
      </View>
      <View style={styles.grow}>
        <Txt weight={600} color={t.sheetInk}>
          {label}
        </Txt>
        <Txt kind="tiny" color={t.sheetQuiet}>
          {small}
        </Txt>
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  uses: { gap: 14, marginTop: 18 },
  use: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', marginTop: 6 },
  fill: { height: 8, borderRadius: 4, backgroundColor: BRAND.pale },
  price: { marginTop: 6 },
  buy: { marginTop: 14 },
  perks: { gap: 14, marginTop: 20 },
  perk: { flexDirection: 'row', gap: 10 },
  legend: { marginTop: 18 },
  tick: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 8,
  },
  box: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
