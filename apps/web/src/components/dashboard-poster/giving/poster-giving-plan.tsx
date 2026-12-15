'use client';
import { useId, type CSSProperties, type ReactNode } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import {
  useGivingPlan,
  useKeepChooser,
  usePausedCount,
} from '@/app/dashboard/giving/sections/use-plan';
import { Money } from '@/components/money';
import { verificationWait } from '@/lib/giving/get-ready';
import { dateOf } from '@/lib/lagos-time';
import { priceParts } from '@/lib/poster-giving-plan';
import { Failed, Slip } from './poster-giving-setup-parts';

// The poster Plan (the Giving board's G12, 15 Dec 2026), the body of its row under the Giving home's
// "Set up.", owner only (today's section list), on the base scene. Presentation only: the plan, the
// price staff set (read from the server, never written here), the month and its grace, the buy and
// renew, their refusals and "If Giving Pro ends" are today's (useGivingPlan, usePausedCount,
// useKeepChooser). A return from our payment partner's checkout proves nothing: Pro starts only
// once the partner's confirmation is recorded, as today.

const COPY = GIVING_COPY.setup;
const WORDS = COPY.plan;

function Body({ children, kind }: { children: ReactNode; kind?: string }) {
  return (
    <div className="dpgu" data-testid="giving-plan" data-plan={kind}>
      {children}
    </div>
  );
}

/** Giving Free and what Giving Pro adds (board: the bold plan, then its line). */
function FreeLines() {
  return (
    <>
      <p className="dpgu-p">
        <b>{WORDS.freeTitle}</b> {WORDS.freeLine}
      </p>
      <p className="dpgu-p">{WORDS.proLine}</p>
    </>
  );
}

/** The price, big (board .gbig): staff's price, read from the server. */
function Price({ priceMinor }: { priceMinor: string }) {
  const { figure, length } = priceParts(priceMinor);
  return (
    <div>
      <p
        className="dpgu-big"
        data-testid="giving-plan-price"
        style={{ '--n': length } as CSSProperties}
      >
        <span className="dpgu-cur">₦</span>
        {figure}
      </p>
      <p className="dpgu-month">{WORDS.perMonth}</p>
    </div>
  );
}

/** Today's wait line: the owner of a pending organisation gets the link to where they stand. */
function Waits({ organisation }: { organisation: GivingOrganisationDetail }) {
  const wait = verificationWait(organisation);
  return (
    <p className="dpgu-hint" data-testid="giving-waits">
      {WORDS.notVerified}
      {wait && (
        <>
          {' '}
          <a className="dpgu-link" href={wait.href}>
            {wait.label}
          </a>
        </>
      )}
    </p>
  );
}

export function PosterPlan({ organisation, onChange }: SectionHandles) {
  const { state, view, busy, line, read, buy } = useGivingPlan(
    organisation,
    onChange,
  );

  if (state === undefined)
    return (
      <Body>
        <Skeleton label={WORDS.loading} />
      </Body>
    );
  if (state === null || view === null)
    return (
      <Body>
        <Failed title={WORDS.loadFailed} onRetry={read} />
      </Body>
    );

  /** "Get Giving Pro for ₦7,000" or "Renew for ₦7,000", and how it is paid. */
  const buyButton = (lead: string, priceMinor: string, small = false) => (
    <>
      <div className="dpgu-btns">
        <button
          type="button"
          className={`dp-pill ${small ? 'dpgu-sm' : 'dpgu-pill'} dpgu-pill-p`}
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
        </button>
      </div>
      <p className="dpgu-hint">{WORDS.payNote}</p>
    </>
  );

  const refused = line && (
    <p className="dpgu-status dpgu-bad" role="alert">
      {line}
    </p>
  );

  return (
    <Body kind={view.kind}>
      {view.kind === 'not_for_sale' ||
      view.kind === 'not_verified' ||
      view.kind === 'for_sale' ? (
        <div className="dpgu dpgu-card">
          <FreeLines />
          {view.kind === 'not_for_sale' && (
            <>
              <p className="dpgu-hint">{WORDS.notForSale}</p>
              {state.lapsedAt && (
                <PausedLine organisationId={organisation.id} />
              )}
            </>
          )}
          {view.kind === 'not_verified' && (
            <>
              <Price priceMinor={view.priceMinor} />
              <Waits organisation={organisation} />
              {state.lapsedAt && (
                <PausedLine organisationId={organisation.id} />
              )}
            </>
          )}
          {view.kind === 'for_sale' && (
            <>
              {view.lapsedAt && (
                <p className="dpgu-p">{WORDS.lapsed(dateOf(view.lapsedAt))}</p>
              )}
              <PausedLine organisationId={organisation.id} />
              <Price priceMinor={view.priceMinor} />
              {buyButton(WORDS.buyLead, view.priceMinor)}
            </>
          )}
          {refused}
        </div>
      ) : view.kind === 'confirming' ? (
        <Slip
          tone="waiting"
          title={WORDS.confirmingTitle}
          actions={
            <>
              {view.checkoutUrl && (
                <button
                  type="button"
                  className="dp-pill dpgu-sm dpgu-pill-p"
                  onClick={() => window.location.assign(view.checkoutUrl!)}
                >
                  {WORDS.continuePayment}
                </button>
              )}
              <button
                type="button"
                className="dp-pill dpgu-sm dpgu-pill-ghost"
                onClick={() => void read()}
              >
                {WORDS.checkAgain}
              </button>
            </>
          }
        >
          <span>{WORDS.confirmingBody}</span>
          {refused}
        </Slip>
      ) : view.kind === 'grace' ? (
        <Slip tone="unsure" title={WORDS.graceTitle}>
          <span>{WORDS.graceBody(dateOf(view.graceEndsAt))}</span>
          {view.renewable &&
            view.priceMinor &&
            buyButton(WORDS.renewLead, view.priceMinor, true)}
          {refused}
        </Slip>
      ) : (
        <div className="dpgu dpgu-card">
          <p className="dpgu-p">
            <b>{WORDS.proTitle}</b> {WORDS.paidUntil(dateOf(view.endsAt))}
          </p>
          <p className="dpgu-hint">
            {view.nextEndsAt
              ? WORDS.nextPaid(dateOf(view.nextEndsAt))
              : WORDS.graceAfter(dateOf(view.graceEndsAt))}
          </p>
          {view.renewable &&
            view.priceMinor &&
            buyButton(WORDS.renewLead, view.priceMinor)}
          {refused}
        </div>
      )}
      {(view.kind === 'pro' || view.kind === 'grace') && (
        <KeepChooser organisationId={organisation.id} />
      )}
    </Body>
  );
}

/** After a lapse: how many categories and admins wait for a renewal (none, nothing shows). */
function PausedLine({ organisationId }: { organisationId: string }) {
  const paused = usePausedCount(organisationId);
  if (!paused || paused.categories + paused.admins === 0) return null;
  return (
    <p className="dpgu-p" data-testid="giving-plan-paused">
      {WORDS.paused(paused.categories, paused.admins)}
    </p>
  );
}

/** "If Giving Pro ends" (board: its card, the categories and the admin who stay, Save). */
function KeepChooser({ organisationId }: { organisationId: string }) {
  const id = useId();
  const {
    keep,
    choices,
    picked,
    tick,
    adminId,
    setAdminId,
    busy,
    line,
    read,
    save,
  } = useKeepChooser(organisationId);

  if (keep === undefined) return <Skeleton label={WORDS.loading} />;
  if (keep === null || choices === null)
    return <Failed title={WORDS.keepLoadFailed} onRetry={read} />;

  return (
    <section
      className="dpgu dpgu-card"
      aria-labelledby={`${id}-title`}
      data-testid="giving-keep"
    >
      <h3 id={`${id}-title`} className="dpgu-h3">
        {WORDS.keepTitle}
      </h3>
      <p className="dpgu-p">{WORDS.keepLead}</p>
      <p className="dpgu-hint">{WORDS.keepAlways}</p>
      {!choices.categories && !choices.admins ? (
        <p className="dpgu-hint">{WORDS.keepAllStay}</p>
      ) : (
        <>
          {!keep.categoriesChosen && choices.categories && (
            <p className="dpgu-hint">{WORDS.keepDefaults}</p>
          )}
          {choices.categories && (
            <fieldset
              className="dpgu-fs"
              aria-describedby={`${id}-categories-hint`}
            >
              <legend>{WORDS.keepCategoriesTitle(keep.limit)}</legend>
              <p id={`${id}-categories-hint`} className="dpgu-hint">
                {WORDS.keepCategoriesHint}
              </p>
              {keep.categories.map((category) => {
                const on = picked.includes(category.id);
                return (
                  <label key={category.id} className="dpgu-chk">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={!on && picked.length >= keep.limit}
                      onChange={() => tick(category.id)}
                    />
                    <span>
                      {category.name}
                      <small>
                        {WORDS.giftsIn90Days(category.giftsLast90Days)}
                      </small>
                    </span>
                  </label>
                );
              })}
              <p className="dpgu-status" aria-live="polite">
                {WORDS.keepCount(picked.length, keep.limit)}
              </p>
            </fieldset>
          )}
          {choices.admins && (
            <fieldset className="dpgu-fs" aria-describedby={`${id}-admin-hint`}>
              <legend>{WORDS.keepAdminTitle}</legend>
              <p id={`${id}-admin-hint`} className="dpgu-hint">
                {WORDS.keepAdminHint}
              </p>
              {keep.admins.map((admin) => (
                <label key={admin.adminId} className="dpgu-chk">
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
          <div className="dpgu-btns">
            <button
              type="button"
              className="dp-pill dpgu-pill dpgu-pill-ghost"
              disabled={busy}
              aria-busy={busy}
              onClick={() => void save()}
            >
              {busy ? WORDS.keepSaving : WORDS.keepSave}
            </button>
            <p
              className={`dpgu-status${line.tone === 'error' ? ' dpgu-bad' : line.text ? ' dpgu-ok' : ''}`}
              role={line.tone === 'error' ? 'alert' : 'status'}
            >
              {line.text}
            </p>
          </div>
        </>
      )}
    </section>
  );
}
