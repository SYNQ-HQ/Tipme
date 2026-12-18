'use client';
import { MONEY_WORDS } from '@tipme/contracts/copy';
import { Money } from '@/components/money';
import type { MoneyBreakdown } from '@/lib/money-words';
import type { NewAccountsBox } from '@/lib/withdraw-state';

/**
 * Withdraw's top figure (flow fixes #9): the same total as Home's, the one ready line under it, and
 * its parts (Arriving, Ready to withdraw, On hold; only the non-zero ones). Drawn inside the
 * instrument, in place of today's "Available" figure.
 */
export function MoneyTotal({
  id,
  money,
}: {
  id: string;
  money: MoneyBreakdown;
}) {
  return (
    <>
      <h2 id={id} className="withdraw__cap">
        {MONEY_WORDS.total}
      </h2>
      <p className="withdraw__figure" data-testid="withdraw-total">
        <Money minor={money.totalMinor} />
      </p>
      {money.readyLine && (
        <p className="withdraw__ready" data-testid="ready-line">
          {money.readyLine}
        </p>
      )}
      {money.parts.length > 0 && (
        <dl className="withdraw__money-parts" data-testid="money-parts">
          {money.parts.map((part) => (
            <div key={part.key} data-part={part.key}>
              <dt>
                {part.label}
                {/* Why some of it is held (fix round 1, I1): the New accounts box explains. */}
                {part.note && (
                  <span className="withdraw__part-note"> · {part.note}</span>
                )}
              </dt>
              <dd>
                <Money minor={part.minor} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

/** One "New accounts" box (flow fixes #12): the wait, the daily limit and the first cap. */
export function NewAccounts({ box }: { box: NewAccountsBox | null }) {
  if (!box) return null;
  return (
    <section
      className="withdraw__new"
      aria-label={box.title}
      data-testid="new-accounts"
    >
      <h3>{box.title}</h3>
      <ul>
        {box.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
