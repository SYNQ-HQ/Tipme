import { DEFAULT_PLAN_FEE_PERCENTS } from '@/lib/fee-share';
import { faqFor } from '@/lib/landing/copy';
import { FaqAccordion } from './faq-accordion';
import { WithFees, type FeesInput } from './with-fees';

/**
 * Eight questions as native <details> (keyboard and screen-reader friendly), one open at a time:
 * they share a name, and FaqAccordion keeps that in every browser and holds the clicked question
 * in place on screen.
 */
export function Faq({
  fees = DEFAULT_PLAN_FEE_PERCENTS,
}: {
  fees?: FeesInput;
}) {
  return (
    <div className="wrap">
      <section
        className="sec pat"
        id="faq"
        data-scene="base"
        aria-labelledby="faqH"
      >
        <div className="faqgrid">
          <div className="faqhead rl">
            <h2 className="h2" id="faqH">
              Questions, answered.
            </h2>
            <p className="small">
              Still stuck? Our team can help from your dashboard.
            </p>
          </div>
          <div className="faq">
            <FaqAccordion />
            <WithFees fees={fees}>
              {(rates) =>
                faqFor(rates).map((f, i) => (
                  <details key={f.q} open={i === 0} name="faq">
                    <summary>{f.q}</summary>
                    <div className="a">
                      {f.a}
                      {f.items && (
                        <ul>
                          {f.items.map((it) => (
                            <li key={it}>{it}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </details>
                ))
              }
            </WithFees>
          </div>
        </div>
      </section>
    </div>
  );
}
