'use client';
import { MONEY_WORDS } from '@tipme/contracts/copy';
import { Amount, AmountText } from '../hidden-amount';
import type { MoneyBreakdown } from '@/lib/money-words';
import type { NewAccountsBox } from '@/lib/withdraw-state';

/**
 * The poster Withdraw's top figure (flow fixes #9): Home's same total, its one ready line and its
 * parts (only the non-zero ones), above every panel, with or without a bank.
 */
export function PosterMoneyTotal({
  id,
  money,
}: {
  id: string;
  money: MoneyBreakdown;
}) {
  return (
    <section className="dpw-main dpw-total" aria-labelledby={id}>
      <div className="dpw-fig">
        <h2 id={id} className="dpw-cap">
          {MONEY_WORDS.total}
        </h2>
        <p className="dpw-big" data-testid="withdraw-total">
          <Amount minor={money.totalMinor} />
        </p>
      </div>
      {money.readyLine && (
        <p className="dpw-fine dpw-ready" data-testid="ready-line">
          <AmountText text={money.readyLine} />
        </p>
      )}
      {money.parts.length > 0 && (
        <dl className="dpw-parts" data-testid="money-parts">
          {money.parts.map((part) => (
            <div key={part.key} data-part={part.key}>
              <dt>
                {part.label}
                {/* Why some of it is held (fix round 1, I1): the New accounts box explains. */}
                {part.note && (
                  <span className="dpw-part-note"> · {part.note}</span>
                )}
              </dt>
              <dd>
                <Amount minor={part.minor} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/** One "New accounts" box (flow fixes #12): the wait, the daily limit and the first cap. */
export function PosterNewAccounts({ box }: { box: NewAccountsBox | null }) {
  if (!box) return null;
  return (
    <section
      className="dpw-new"
      aria-label={box.title}
      data-testid="new-accounts"
    >
      <h3>{box.title}</h3>
      <ul>
        {box.lines.map((line) => (
          <li key={line}>
            <AmountText text={line} />
          </li>
        ))}
      </ul>
    </section>
  );
}
