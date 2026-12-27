import type { CSSProperties } from 'react';
import { FaqAccordion } from '@/components/landing/faq-accordion';
import type { ProFeatureGroup } from '@/lib/pro-features';
import { SiteProOffer } from './site-pro-offer';

const Tick = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

/**
 * Pro in the home page's look. The lists, the questions and the live rates are the page's own
 * (app/pro/page.tsx); the price, who is looking and buying are the offer's (use-pro-offer.ts).
 */
export function SitePro({
  freePercent,
  proPercent,
  groups,
  keeps,
  faq,
}: {
  freePercent: number;
  proPercent: number;
  groups: ProFeatureGroup[];
  keeps: string[];
  faq: { q: string; a: string }[];
}) {
  return (
    <>
      <div className="wrap" id="top">
        <section
          className="st-hero"
          data-scene="base"
          aria-labelledby="pro-title"
        >
          <div className="copy">
            <h1 id="pro-title" className="st-h1 st-h1--big">
              Grow your appreciation.
            </h1>
            <p className="lede st-lede">
              TipMe helps you receive appreciation. Pro helps it grow: a page
              that looks like you, numbers that make sense, and links that show
              where your tips come from.
            </p>
          </div>
          <SiteProOffer />
        </section>
      </div>
      <div className="wrap">
        <section className="st-say pat" data-scene="purple">
          <p className="rv">
            On Pro, TipMe keeps <em>{proPercent}%</em> of each tip instead of{' '}
            {freePercent}%.
          </p>
        </section>
      </div>
      <div className="wrap">
        <section
          className="sec st-adds"
          data-scene="lilac"
          aria-labelledby="pro-adds-title"
        >
          <h2 id="pro-adds-title" className="h2 rl">
            What Pro adds
          </h2>
          <div className="st-adds__grid">
            {groups.map((group, i) => (
              <div
                key={group.title}
                className="st-adds__card rv"
                style={{ '--d': `${(i % 2) * 0.1}s` } as CSSProperties}
              >
                <h3>{group.title}</h3>
                <p>{group.line}</p>
                <ul>
                  {group.items.map((item) => (
                    <li key={item.name}>
                      <strong>
                        {item.name}
                        {item.coming && <span className="off">Coming</span>}
                      </strong>
                      <span>{item.detail}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>
      <div className="wrap">
        <section
          className="journey st-free rv"
          data-scene="base"
          aria-labelledby="pro-free-title"
        >
          <h2 id="pro-free-title" className="h2">
            Free stays genuinely useful
          </h2>
          <p>These are never behind Pro.</p>
          <ul>
            {keeps.map((line) => (
              <li key={line}>
                <Tick />
                {line}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div className="wrap">
        <section
          className="sec pat"
          id="faq"
          data-scene="base"
          aria-labelledby="pro-faq-title"
        >
          <div className="faqgrid">
            <div className="faqhead rl">
              <h2 id="pro-faq-title" className="h2">
                Questions
              </h2>
            </div>
            <div className="faq">
              <FaqAccordion />
              {faq.map(({ q, a }, i) => (
                <details key={q} open={i === 0} name="pro-faq">
                  <summary>{q}</summary>
                  <div className="a">{a}</div>
                </details>
              ))}
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
