'use client';
import { useId } from 'react';
import type { OpsBusinessDetail } from '@tipme/contracts';
import { InputField } from '@tipme/ui';
import { ReasonAction } from '@/components/ops/reason-action';
import { dailyLimitTyped } from '@/lib/business/daily-limit';
import { naira } from '@/lib/money';

/**
 * What a business can withdraw in a day (owner, 28 Dec 2026), and the two changes staff can ask
 * for: a higher limit, or back to everyone's. Both wait for a second person.
 */
export function BusinessDailyLimit({
  limit,
  manage,
  onChange,
}: {
  limit: OpsBusinessDetail['withdrawalLimit'];
  manage: boolean;
  onChange: (
    dailyLimitMinor: string | null,
    reason: string,
  ) => Promise<string | null>;
}) {
  const id = useId();
  return (
    <>
      <p>
        It can withdraw up to{' '}
        <strong className="money">{naira(limit.dailyMinor)}</strong> a day.{' '}
        {limit.own ? (
          <>
            That’s its own limit. The usual one is{' '}
            <span className="money">{naira(limit.usualMinor)}</span>.
          </>
        ) : (
          'That’s the usual limit.'
        )}
      </p>
      {manage && (
        <>
          <p className="tm-hint">
            Raise it only after checking the business’s takings with an owner. A
            second staff member approves it, and it applies at once after that.
          </p>
          <div className="ops-actions">
            <ReasonAction
              open="Change the limit…"
              field="What did you check, and with whom?"
              submit="Change the limit"
              onSubmit={async (reason, form) => {
                const typed = dailyLimitTyped(
                  String(form.get('limit') ?? ''),
                  limit,
                );
                return 'problem' in typed
                  ? typed.problem
                  : onChange(typed.minor, reason);
              }}
            >
              <InputField
                id={`${id}-limit`}
                name="limit"
                className="money"
                label="New daily limit (NGN)"
                hint={`More than ${naira(limit.usualMinor)}, up to ${naira(limit.mostMinor)}.`}
                inputMode="decimal"
                autoComplete="off"
                autoFocus
              />
            </ReasonAction>
            {limit.own && (
              <ReasonAction
                open="Back to the usual limit…"
                field="Why put it back?"
                submit="Put it back"
                onSubmit={(reason) => onChange(null, reason)}
              />
            )}
          </div>
        </>
      )}
    </>
  );
}
