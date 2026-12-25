'use client';
import { useEffect, useId, useRef, useState } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import { Button, Skeleton, Slip, StateLine } from '@tipme/ui';
import { useBusinessPlan } from '@/components/dashboard-poster/business/use-business-plan';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import { useOnline } from '@/components/use-online';
import { ASK_FOR_BUSINESS_PRO, PLAN_HASH } from '@/lib/business/pro-api';
import { planView, proAllows, thanksLine } from '@/lib/business/pro-plan';
import { unfinishedCheckout } from '@/lib/pro-buy';

/**
 * The plan on today's Business page (the new dashboard has its own screen for it): where the bell, the
 * mails and the checkout lead, so nobody on this page is sent to a plan it doesn't show. The same
 * reads and the same words as that screen, in this page's own pieces. Nothing while Business Pro is off.
 */
export function PlanSection({
  business,
  onChanged,
}: {
  business: BusinessDetail;
  onChanged: () => void;
}) {
  const id = useId();
  const { name, status, you } = business;
  const model = useBusinessPlan(business.id, you.role !== 'owner');
  const online = useOnline();
  const [renew, setRenew] = useState(false);
  const [said, say] = useState<{ tone: 'status' | 'error'; words: string }>();
  const { pro, read, thanks } = model;

  // The section arrives after the page: the address that asked for it is followed now.
  const section = useRef<HTMLElement>(null);
  const settled = read !== 'loading';
  useEffect(() => {
    if (settled && window.location.hash === PLAN_HASH)
      section.current?.scrollIntoView();
  }, [settled]);
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  });
  useEffect(() => {
    if (thanks) changed.current();
  }, [thanks]);

  if (read === 'off') return null;
  const resumeHref = unfinishedCheckout(pro?.openPurchase);
  const view =
    pro &&
    planView({
      name,
      role: you.role,
      status,
      pro,
      followed: model.followed,
      online,
      resumeHref,
      free: business.freeLimits,
    });
  const buy = view?.acts.find((act) => act.kind === 'buy');
  const stop = view?.acts.find((act) => act.kind === 'stop-renewing');
  const renewOffered = Boolean(buy && pro?.autoRenew.available.card);
  return (
    <section
      ref={section}
      id="plan"
      aria-labelledby="plan-title"
      className="business-section"
    >
      <h2 id="plan-title">Plan</h2>
      {!view ? (
        read === 'failed' ? (
          <LoadFailed
            title="We couldn’t load your plan"
            onRetry={async () => model.retry()}
          />
        ) : (
          <Skeleton label="Loading your plan" />
        )
      ) : (
        <div className="business-plan" data-testid="business-plan">
          <p className="business-standing">
            <strong>{view.hi}</strong>
            <span>{view.say.map((part) => part.text).join('')}</span>
          </p>
          {view.big.kind === 'price' && (
            <p>
              Business Pro is <Money minor={view.big.amountMinor} /> a month.{' '}
              {proAllows()}: staff and places.
            </p>
          )}
          {view.slips.map((slip) => (
            <Slip
              key={slip.id}
              tone={slip.tone}
              title={slip.title}
              data-testid={`plan-${slip.id}`}
              actions={
                slip.acts.length > 0 &&
                slip.acts.map(({ kind, label }) => (
                  <Button
                    key={kind}
                    variant="secondary"
                    onClick={() =>
                      kind === 'continue' && resumeHref
                        ? window.location.assign(resumeHref)
                        : model.checkAgain()
                    }
                  >
                    {label}
                  </Button>
                ))
              }
            >
              {slip.body && <p>{slip.body}</p>}
            </Slip>
          ))}
          <p className="tm-hint">
            {view.usage
              .map(
                ({ label, used, limit, note }) =>
                  `${label}: ${used} of ${limit}. ${note ?? ''}`,
              )
              .join(' ')}
          </p>
          {renewOffered && (
            <div className="tip-remember">
              <input
                id={`${id}-renew`}
                type="checkbox"
                checked={renew}
                disabled={model.busy}
                onChange={(event) => setRenew(event.target.checked)}
              />
              <label htmlFor={`${id}-renew`}>
                Renew every month. Pays{' '}
                <Money minor={pro!.price!.amountMinor} /> from this card a day
                before each month ends. Turn it off any time.
              </label>
            </div>
          )}
          <div className="business-plan__keys">
            {buy && (
              <Button
                disabled={model.busy || buy.disabled}
                aria-busy={model.busy || undefined}
                onClick={() =>
                  void model.buy(pro!.price!.amountMinor, renewOffered && renew)
                }
              >
                {model.busy ? (
                  'Taking you to payment…'
                ) : (
                  <span>
                    {buy.label} · <Money minor={pro!.price!.amountMinor} />
                  </span>
                )}
              </Button>
            )}
            {stop && (
              <Button
                variant="secondary"
                disabled={model.busy || stop.disabled}
                onClick={() =>
                  void model.stopRenewing().then((off) =>
                    say(
                      off
                        ? { tone: 'status', words: 'Auto-renew is off.' }
                        : {
                            tone: 'error',
                            words:
                              'We couldn’t turn auto-renew off. Please try again.',
                          },
                    ),
                  )
                }
              >
                {stop.label}
              </Button>
            )}
            {view.acts.some((act) => act.kind === 'ask') && (
              <a
                className="tm-button tm-button--secondary"
                href={ASK_FOR_BUSINESS_PRO}
              >
                Ask for Business Pro
              </a>
            )}
          </div>
          {buy && (
            <p className="tm-hint">
              You pay by card or bank transfer on our payment partner’s page,
              then come back here.
            </p>
          )}
          <StateLine tone="error">{model.problem}</StateLine>
          {said && <StateLine tone={said.tone}>{said.words}</StateLine>}
          {thanks && pro && (
            <StateLine tone="status">{thanksLine(name, pro)}</StateLine>
          )}
        </div>
      )}
    </section>
  );
}
