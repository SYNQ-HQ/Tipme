'use client';
import { useEffect, useRef, useState } from 'react';
import type { GivingOrganisationDetail, GivingPro } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import type { SectionProps } from '@/app/dashboard/giving/giving-shell';
import {
  useGivingPlan,
  useKeepChooser,
  usePausedCount,
} from '@/app/dashboard/giving/sections/use-plan';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useOnline } from '@/components/use-online';
import {
  keepChoices,
  paidUntil,
  type GivingPlanView,
} from '@/lib/giving/pro-plan';
import {
  listGivingAdmins,
  loadGivingKeep,
  loadGivingPro,
} from '@/lib/giving/setup-api';
import { unfinishedCheckout } from '@/lib/pro-buy';
import {
  PLAN_PERKS,
  UNCONFIRMED,
  buyWords,
  keptLongest,
  landed,
  planLine,
  planNeeds,
  planUse,
  refusalWords,
} from '@/lib/redesign-giving-running';
import { useReadAgain } from './giving-list-parts';
import { useOnce, useShowing } from './giving-reads';
import { Bone, LoadFailedCard } from './parts';
import { Price } from './pro-pay';
import { Main, Problem, SetRow, SetSheet } from './settings-parts';

const WORDS = GIVING_COPY.setup.plan;

/** Whether Giving Pro is in its last days or has ended: said beside Plan in the list. */
export const usePlanNeeds = (
  { id, plan }: GivingOrganisationDetail,
  /** Changes when it may have been paid for. */
  after: string,
  wanted: boolean,
) =>
  useOnce(
    wanted ? `${id} ${plan} ${after}` : null,
    () => loadGivingPro(id),
    (state) => planNeeds(state),
  );

/**
 * The owner's plan (batch 10, approved 27 Dec 2026): what it is and until when, one month at a time,
 * and what happens when it ends. The plan, the price, buying and the choice of what stays are
 * today's; the payment itself is on the payment page, as today.
 */
export function GivingPlan({
  organisation,
  onChange,
  shown,
  say,
}: SectionProps & { shown: boolean; say: (words: string) => void }) {
  const model = useGivingPlan(organisation, onChange, { keep: true });
  const { state, view, read } = model;
  const card = useRef<HTMLParagraphElement>(null);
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

  // A payment is made on another page, often in a bank's app or another tab: look again on the way
  // back, so a month already paid for isn't offered again.
  useReadAgain(shown, read);
  // Not while one is being opened: it would be taken for a payment waited for.
  const looks = (waiting || shown) && !model.busy;
  useEffect(() => {
    if (!looks) return;
    const look = () => {
      if (document.visibilityState === 'visible' && navigator.onLine)
        void read();
    };
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
    };
  }, [looks, read]);

  // It landed or closed, and what was pressed is gone: go on from the plan itself.
  const waited = useRef(false);
  useEffect(() => {
    if (!view) return;
    if (waited.current && !waiting) {
      if (!unconfirmed) say('Giving Pro is on');
      if (document.activeElement === document.body)
        card.current?.focus({ preventScroll: true });
    }
    waited.current = waiting;
  }, [view, waiting, unconfirmed, say]);

  if (!state || !view)
    return state === undefined ? (
      <div role="status" className="dr-panel dr-bones">
        <span className="sr-only">Loading your plan</span>
        <Bone height={32} width="50%" />
        <Bone height={60} />
        <Bone height={44} />
      </div>
    ) : (
      <LoadFailedCard onRetry={async () => void (await read())} />
    );
  return (
    <div className="dr-setcol dr-gplan">
      {view.kind === 'confirming' && (
        <Waiting state={state} read={read} line={model.line} />
      )}
      <section className="dr-card" aria-label="Your plan now">
        <p ref={card} tabIndex={-1} className="dr-lead">
          {state.plan === 'pro' ? 'Giving Pro' : 'Giving Free'}
        </p>
        {state.lapsedAt && state.plan === 'free' ? (
          <Lapsed id={organisation.id} state={state} />
        ) : (
          <p className="dr-quiet">{planLine(state, null)}</p>
        )}
        <Use organisation={organisation} plan={state.plan} shown={shown} />
      </section>
      <Buy
        organisation={organisation}
        state={state}
        view={view}
        model={model}
        problem={model.line || (unconfirmed ? UNCONFIRMED : '')}
      />
      {(view.kind === 'pro' || view.kind === 'grace') && (
        <Ends id={organisation.id} say={say} />
      )}
    </div>
  );
}

/** After it ended: how much is put away, once that is read. */
function Lapsed({ id, state }: { id: string; state: GivingPro }) {
  return <p className="dr-quiet">{planLine(state, usePausedCount(id))}</p>;
}

function Use({
  organisation,
  plan,
  shown,
}: {
  organisation: GivingOrganisationDetail;
  plan: 'free' | 'pro';
  shown: boolean;
}) {
  // Read again on the way back to it: purposes and people change in other parts.
  const showing = useShowing(organisation, 'plan', shown);
  const team = useOnce(
    shown ? organisation.id : null,
    () => listGivingAdmins(organisation.id),
    (rows) => rows,
  );
  return (
    <div className="dr-bizuse">
      {planUse(plan, showing, team).map(({ label, used, limit }) => (
        <div key={label}>
          <p>
            <span>{label}</span>
            <b>
              {used ?? <span className="sr-only">Not loaded</span>}{' '}
              <small>{limit === null ? 'no limit' : `of ${limit}`}</small>
            </b>
          </p>
          {limit !== null && (
            <i aria-hidden="true">
              <i style={{ width: `${((used ?? 0) / limit) * 100}%` }} />
            </i>
          )}
        </div>
      ))}
    </div>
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
  const resumeHref = unfinishedCheckout(state.openPurchase);
  return (
    <section className="dr-panel" aria-labelledby="giving-waiting">
      <h2 id="giving-waiting">We’re waiting for your payment</h2>
      <p className="dr-soft">
        {state.plan === 'pro'
          ? 'Your next month is added as soon as it lands.'
          : 'Giving Pro starts as soon as it lands.'}{' '}
        You don’t need to pay again.
      </p>
      <Problem text={refusalWords(line)} />
      <div className="dr-acts">
        {resumeHref && (
          <a className="dr-btn dr-btn--purple" href={resumeHref}>
            Go back to paying
          </a>
        )}
        <button
          type="button"
          className="dr-btn dr-btn--quiet"
          disabled={!online}
          aria-busy={busy}
          onClick={() => {
            if (busy) return;
            setBusy(true);
            setSaid('');
            void read().then((ok) => {
              setBusy(false);
              setSaid(ok ? 'Still waiting.' : 'We couldn’t check. Try again.');
            });
          }}
        >
          Check again
        </button>
      </div>
      <p className="dr-hint dr-gplan__said" role="status">
        {said}
      </p>
    </section>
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
  const online = useOnline();
  if (view.kind === 'confirming') return null;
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
        <p className="dr-give__under">{buyWords('pro', organisation)}</p>
        <Problem text={refusalWords(problem)} />
      </>
    );
  return (
    <section
      className="dr-panel"
      aria-label={pro ? 'Renew for another month' : 'Giving Pro'}
    >
      <h2>{pro ? 'Renew for another month' : 'Giving Pro'}</h2>
      {price ? (
        <p className="dr-pro__price">
          <Price minor={price} />
          <small> a month</small>
        </p>
      ) : (
        <p className="dr-soft">
          <b>It isn’t on sale yet.</b> This is what it adds.
        </p>
      )}
      <Problem text={refusalWords(problem)} />
      {price && open ? (
        <>
          <button
            type="button"
            className="dr-btn dr-btn--purple"
            disabled={!online}
            aria-busy={busy}
            onClick={() => void buy(price)}
          >
            {busy
              ? WORDS.starting
              : again
                ? 'Renew Giving Pro'
                : 'Get Giving Pro'}
          </button>
          <p className="dr-hint">
            Card or bank transfer. It’s never taken from gifts, and it doesn’t
            renew by itself.
          </p>
        </>
      ) : (
        price && <p className="dr-soft">{buyWords('free', organisation)}</p>
      )}
      {!pro && (
        <ul className="dr-bizperks">
          {PLAN_PERKS.map(({ title, small }) => (
            <li key={title}>
              <NavIcon name="check" />
              <span>
                {title}
                <small>{small}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Ends({ id, say }: { id: string; say: (words: string) => void }) {
  const [open, setOpen] = useState(false);
  const chooses = useOnce(
    id,
    () => loadGivingKeep(id),
    (keep) => {
      const { categories, admins } = keepChoices(keep);
      return categories || admins;
    },
  );
  return (
    <section className="dr-panel dr-setlist">
      <SetRow
        title="If Giving Pro ends"
        now={chooses ? 'Choose what stays' : 'What happens then'}
        onClick={() => setOpen(true)}
      />
      {open && (
        <Keep
          id={id}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            say('Saved. This is what stays if Giving Pro ends');
          }}
        />
      )}
    </section>
  );
}

function Keep({
  id,
  onClose,
  onSaved,
}: {
  id: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const online = useOnline();
  const chooser = useKeepChooser(id);
  const { keep, choices, picked, adminId, busy, line } = chooser;
  const start = keep?.keep.categoryIds;
  const untouched =
    start?.length === picked.length &&
    start.every((one) => picked.includes(one));
  const longest = keep ? keptLongest(keep.admins) : null;
  return (
    <SetSheet title="If Giving Pro ends" busy={busy} onClose={onClose}>
      <p className="dr-soft">
        You go back to Giving Free. Branch admins, Finance and Viewers can’t get
        in, and purposes at one branch are put away. Your links and codes still
        work, and past gifts are kept. Renew and everything comes back.
      </p>
      {keep === undefined ? (
        <div role="status" className="dr-bones">
          <span className="sr-only">Loading what stays</span>
          <Bone height={48} />
          <Bone height={48} />
        </div>
      ) : !keep || !choices ? (
        <>
          <Problem text={WORDS.keepLoadFailed} />
          <Main type="button" onClick={() => void chooser.read()}>
            Try again
          </Main>
        </>
      ) : !choices.categories && !choices.admins ? (
        <>
          <p className="dr-soft">
            <b>All your purposes and your HQ admin stay.</b> They fit Giving
            Free.
          </p>
          <Main type="button" onClick={onClose}>
            Done
          </Main>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void chooser.save().then((saved) => saved && onSaved());
          }}
        >
          {choices.categories ? (
            <>
              <fieldset className="dr-choices dr-gplan__keep">
                <legend>Purposes that stay, up to {keep.limit}</legend>
                {keep.categories.map((one) => {
                  const on = picked.includes(one.id);
                  const full = !on && picked.length >= keep.limit;
                  return (
                    <label key={one.id} data-off={full}>
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={full}
                        onChange={() => chooser.tick(one.id)}
                      />
                      <span>
                        {one.name}
                        <small>
                          {one.giftsLast90Days.toLocaleString('en-NG')}{' '}
                          {one.giftsLast90Days === 1 ? 'gift' : 'gifts'} in 90
                          days
                        </small>
                      </span>
                    </label>
                  );
                })}
              </fieldset>
              <p role="status">
                <b>
                  {picked.length} of {keep.limit} chosen
                </b>
              </p>
              <p className="dr-hint">
                {!keep.categoriesChosen && untouched
                  ? 'You haven’t chosen yet, so these are the ones with the most gifts. If you don’t, it’s worked out again when Giving Pro ends.'
                  : 'Any you leave out are filled by the ones with the most gifts.'}
              </p>
            </>
          ) : (
            <p className="dr-soft">
              <b>All your purposes stay.</b>
            </p>
          )}
          {choices.admins && (
            <fieldset className="dr-choices dr-gplan__keep">
              <legend>The HQ admin who stays</legend>
              {keep.admins.map((admin) => (
                <label key={admin.adminId}>
                  <input
                    type="radio"
                    name={`stays-${id}`}
                    checked={(adminId ?? longest) === admin.adminId}
                    onChange={() => chooser.setAdminId(admin.adminId)}
                  />
                  <span>
                    {admin.name}
                    {admin.adminId === longest && <small>Here longest</small>}
                  </span>
                </label>
              ))}
              <p className="dr-hint">
                Any others can’t get in until you renew.
              </p>
            </fieldset>
          )}
          <Problem text={line.tone === 'error' ? line.text : ''} />
          <Main busy={busy} disabled={!online}>
            Save
          </Main>
        </form>
      )}
    </SetSheet>
  );
}
