'use client';
import { useCallback, useEffect, useId, useState } from 'react';
import type { GivingLapseKeep, GivingPro } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, Skeleton, Slip, StateLine } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import {
  givingPlanView,
  keepChoices,
  keepRequest,
  planRefusal,
  toggleKept,
} from '@/lib/giving/pro-plan';
import {
  loadGivingKeep,
  loadGivingOrganisation,
  loadGivingPro,
  saveGivingKeep,
  startGivingPro,
} from '@/lib/giving/setup-api';
import { dateOf } from '@/lib/lagos-time';
import type { SectionProps } from '../giving-shell';
import { WaitsLine } from '../waits-on-verification';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.plan;

/**
 * Giving Pro (Task 13, spec §7), for the owner only: the plan, the price staff set (none means it
 * isn't on sale, O3), the month and its grace, and buying a month on our payment partner's
 * checkout. A return from the checkout proves nothing: this reads the server again, and Pro starts
 * only once the partner's confirmation is recorded. TODO(giving-auto-renew): no auto-renew (G-R23).
 * Task 14 (spec §7.1): on Pro, the owner chooses what stays when it ends; on Free after a lapse,
 * the section says what is paused until a renewal.
 */
export function PlanSection({ organisation, onChange }: SectionProps) {
  const [state, setState] = useState<GivingPro | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState('');

  const read = useCallback(async () => {
    const result = await loadGivingPro(organisation.id);
    setState(result.ok ? result.data : null);
    // The plan moved (a payment confirmed, or a lapse): every section re-reads the organisation.
    if (result.ok && result.data.plan !== organisation.plan) {
      const fresh = await loadGivingOrganisation(organisation.id);
      if (fresh.ok) onChange(fresh.data);
    }
  }, [organisation.id, organisation.plan, onChange]);

  useEffect(() => {
    void loadGivingPro(organisation.id).then((result) =>
      setState(result.ok ? result.data : null),
    );
  }, [organisation.id]);
  // Back from our payment partner's page may restore this page from the back/forward cache, still
  // busy (as appreciation-form.tsx handles for tips): the buy button is ready again.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(false);
    };
    addEventListener('pageshow', restored);
    return () => removeEventListener('pageshow', restored);
  }, []);

  if (state === undefined) return <Skeleton label={WORDS.loading} />;
  if (state === null)
    return <LoadFailed dense title={WORDS.loadFailed} onRetry={read} />;

  const view = givingPlanView(state, organisation.status);

  const buy = async (priceMinor: string) => {
    if (busy) return;
    setBusy(true);
    setLine('');
    const result = await startGivingPro(organisation.id, priceMinor);
    if (result.ok && result.data.checkoutUrl) {
      window.location.assign(result.data.checkoutUrl);
      return;
    }
    setBusy(false);
    if (result.ok) {
      await read();
      return;
    }
    setLine(planRefusal(result.code));
    if (result.code !== 'NETWORK') await read();
  };

  /** "Get Giving Pro for ₦7,000" or "Renew for ₦7,000", the amount in the money face. */
  const buyButton = (lead: string, priceMinor: string) => (
    <>
      <Button
        variant="continue"
        disabled={busy}
        aria-busy={busy}
        onClick={() => void buy(priceMinor)}
      >
        {busy ? (
          WORDS.starting
        ) : (
          <>
            {lead} <Money minor={priceMinor} />
          </>
        )}
      </Button>
      <p className="tm-hint">{WORDS.payNote}</p>
    </>
  );

  return (
    <div
      className="giving-plan"
      data-testid="giving-plan"
      data-plan={view.kind}
    >
      {view.kind === 'not_for_sale' ||
      view.kind === 'not_verified' ||
      view.kind === 'for_sale' ? (
        <>
          <p className="business-standing">
            <strong>{WORDS.freeTitle}</strong>
            <span>{WORDS.freeLine}</span>
          </p>
          <p>{WORDS.proLine}</p>
          {view.kind === 'not_for_sale' && (
            <>
              <p className="tm-hint">{WORDS.notForSale}</p>
              {state.lapsedAt && (
                <PausedLine organisationId={organisation.id} />
              )}
            </>
          )}
          {view.kind === 'not_verified' && (
            <>
              <p className="giving-plan__price">
                <strong>
                  <Money minor={view.priceMinor} /> {WORDS.perMonth}
                </strong>
              </p>
              <WaitsLine organisation={organisation}>
                {WORDS.notVerified}
              </WaitsLine>
              {state.lapsedAt && (
                <PausedLine organisationId={organisation.id} />
              )}
            </>
          )}
          {view.kind === 'for_sale' && (
            <>
              {view.lapsedAt && (
                <p className="tm-hint">{WORDS.lapsed(dateOf(view.lapsedAt))}</p>
              )}
              <PausedLine organisationId={organisation.id} />
              <p className="giving-plan__price">
                <strong>
                  <Money minor={view.priceMinor} /> {WORDS.perMonth}
                </strong>
              </p>
              {buyButton(WORDS.buyLead, view.priceMinor)}
            </>
          )}
        </>
      ) : view.kind === 'confirming' ? (
        <Slip
          tone="waiting"
          title={WORDS.confirmingTitle}
          actions={
            <>
              {view.checkoutUrl && (
                <Button
                  variant="continue"
                  onClick={() => window.location.assign(view.checkoutUrl!)}
                >
                  {WORDS.continuePayment}
                </Button>
              )}
              <Button variant="secondary" onClick={() => void read()}>
                {WORDS.checkAgain}
              </Button>
            </>
          }
        >
          <p>{WORDS.confirmingBody}</p>
        </Slip>
      ) : view.kind === 'grace' ? (
        <Slip tone="unsure" title={WORDS.graceTitle} live="none">
          <p>{WORDS.graceBody(dateOf(view.graceEndsAt))}</p>
          {view.renewable &&
            view.priceMinor &&
            buyButton(WORDS.renewLead, view.priceMinor)}
        </Slip>
      ) : (
        <>
          <p className="business-standing">
            <strong>{WORDS.proTitle}</strong>
            <span>{WORDS.paidUntil(dateOf(view.endsAt))}</span>
          </p>
          {view.nextEndsAt ? (
            <p className="tm-hint">{WORDS.nextPaid(dateOf(view.nextEndsAt))}</p>
          ) : (
            <p className="tm-hint">
              {WORDS.graceAfter(dateOf(view.graceEndsAt))}
            </p>
          )}
          {view.renewable &&
            view.priceMinor &&
            buyButton(WORDS.renewLead, view.priceMinor)}
        </>
      )}
      {line && <StateLine tone="error">{line}</StateLine>}
      {(view.kind === 'pro' || view.kind === 'grace') && (
        <KeepChooser organisationId={organisation.id} />
      )}
    </div>
  );
}

/** After a lapse: how many categories and admins wait for a renewal (none, nothing shows). */
function PausedLine({ organisationId }: { organisationId: string }) {
  const [paused, setPaused] = useState<GivingLapseKeep['paused'] | null>(null);
  useEffect(() => {
    void loadGivingKeep(organisationId).then((result) =>
      setPaused(result.ok ? result.data.paused : null),
    );
  }, [organisationId]);
  if (!paused || paused.categories + paused.admins === 0) return null;
  return (
    <p className="tm-hint" data-testid="giving-plan-paused">
      {WORDS.paused(paused.categories, paused.admins)}
    </p>
  );
}

/**
 * What stays when Giving Pro ends (spec §7.1): up to 6 organisation categories and one HQ admin.
 * Shown with the server's answer of what would stay now (the owner's saved choice, else the
 * defaults); saving sends the ticks as they are, and the server re-checks them (ruling G-R13).
 */
function KeepChooser({ organisationId }: { organisationId: string }) {
  const id = useId();
  const [keep, setKeep] = useState<GivingLapseKeep | null | undefined>(
    undefined,
  );
  const [picked, setPicked] = useState<string[]>([]);
  const [adminId, setAdminId] = useState<string | null>(null);
  // Whether the owner ticked a category here: until then the categories stay on the default.
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<{ tone: 'status' | 'error'; text: string }>({
    tone: 'status',
    text: '',
  });

  const take = useCallback((data: GivingLapseKeep) => {
    setKeep(data);
    setPicked(data.keep.categoryIds);
    setAdminId(data.keep.adminId);
    setTouched(false);
  }, []);
  const read = useCallback(async () => {
    const result = await loadGivingKeep(organisationId);
    if (result.ok) take(result.data);
    else setKeep(null);
  }, [organisationId, take]);
  useEffect(() => {
    void loadGivingKeep(organisationId).then((result) =>
      result.ok ? take(result.data) : setKeep(null),
    );
  }, [organisationId, take]);

  if (keep === undefined) return <Skeleton label={WORDS.loading} />;
  if (keep === null)
    return <LoadFailed dense title={WORDS.keepLoadFailed} onRetry={read} />;

  const choices = keepChoices(keep);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setLine({ tone: 'status', text: '' });
    const result = await saveGivingKeep(
      organisationId,
      keepRequest(keep, picked, adminId, touched),
    );
    setBusy(false);
    if (result.ok) {
      take(result.data);
      setLine({ tone: 'status', text: WORDS.keepSaved });
      return;
    }
    if (result.code === 'VALIDATION_FAILED') {
      setLine({ tone: 'error', text: WORDS.keepChanged });
      await read();
      return;
    }
    setLine({
      tone: 'error',
      text: result.code === 'NETWORK' ? COPY.offline : WORDS.failed,
    });
  };

  return (
    <section
      className="giving-keep"
      aria-labelledby={`${id}-title`}
      data-testid="giving-keep"
    >
      <h3 id={`${id}-title`}>{WORDS.keepTitle}</h3>
      <p>{WORDS.keepLead}</p>
      <p className="tm-hint">{WORDS.keepAlways}</p>
      {!choices.categories && !choices.admins ? (
        <p className="tm-hint">{WORDS.keepAllStay}</p>
      ) : (
        <>
          {!keep.categoriesChosen && choices.categories && (
            <p className="tm-hint">{WORDS.keepDefaults}</p>
          )}
          {choices.categories && (
            <fieldset
              className="giving-choices"
              aria-describedby={`${id}-categories-hint`}
            >
              <legend>{WORDS.keepCategoriesTitle(keep.limit)}</legend>
              <p id={`${id}-categories-hint`} className="tm-hint">
                {WORDS.keepCategoriesHint}
              </p>
              {keep.categories.map((category) => {
                const on = picked.includes(category.id);
                return (
                  <label key={category.id} className="giving-choice">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={!on && picked.length >= keep.limit}
                      onChange={() => {
                        setTouched(true);
                        setPicked((now) =>
                          toggleKept(now, category.id, keep.limit),
                        );
                      }}
                    />
                    <span className="giving-keep__item">
                      <span>{category.name}</span>
                      <span className="tm-hint">
                        {WORDS.giftsIn90Days(category.giftsLast90Days)}
                      </span>
                    </span>
                  </label>
                );
              })}
              <p className="tm-hint" aria-live="polite">
                {WORDS.keepCount(picked.length, keep.limit)}
              </p>
            </fieldset>
          )}
          {choices.admins && (
            <fieldset
              className="giving-choices"
              aria-describedby={`${id}-admin-hint`}
            >
              <legend>{WORDS.keepAdminTitle}</legend>
              <p id={`${id}-admin-hint`} className="tm-hint">
                {WORDS.keepAdminHint}
              </p>
              {keep.admins.map((admin) => (
                <label key={admin.adminId} className="giving-choice">
                  <input
                    type="radio"
                    name={`${id}-admin`}
                    checked={adminId === admin.adminId}
                    onChange={() => setAdminId(admin.adminId)}
                  />
                  <span>{admin.name}</span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="business-details__send">
            <Button
              variant="secondary"
              disabled={busy}
              aria-busy={busy}
              onClick={() => void save()}
            >
              {busy ? WORDS.keepSaving : WORDS.keepSave}
            </Button>
            <StateLine tone={line.tone}>{line.text}</StateLine>
          </div>
        </>
      )}
    </section>
  );
}
