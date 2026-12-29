import { CURRENT_FEE_POLICY, WITHDRAWAL_FEE_COPY_MINOR } from '@tipme/domain';
import { Container, ProBadge } from '@tipme/ui';
import { ProOffer } from '@/components/marketing/pro-offer';
import { ProPoster } from '@/components/public-poster/pro-poster';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { formatNaira } from '@/lib/demo-amount';
import { WITHDRAWAL_FEE_COPY, type PlanFeePercents } from '@/lib/fee-share';
import { getPlanFees } from '@/lib/plan-fees-api';
import { marketingMetadata } from '@/lib/metadata';
import { proFeatureGroupsFor } from '@/lib/pro-features';

export const metadata = marketingMetadata(
  'Pro',
  'TipMe Pro: grow your appreciation. A page and QR code that look like you, your own tip amounts and up to 8 links.',
  '/pro',
);

// The page waits for the dashboard_poster switch (kept 15 seconds per web instance, as for /give),
// so it is rendered for each visit rather than from a shell that would pick a look before it knows.
export const instant = false;

// The ProPage board (approved 11 Nov 2026); its items live in lib/pro-features.ts, shared with the
// poster Settings' Pro tile.
const GROUPS = proFeatureGroupsFor(CURRENT_FEE_POLICY.minTipMinor);

/** What Free keeps, at the live rates (owner, 18 Nov 2026). */
const freeKeeps = ({ freePercent }: PlanFeePercents) => [
  `Receiving tips, with no monthly fee: TipMe keeps ${freePercent}% of each tip, payment processing included`,
  'Your page, username, photo and cover',
  'Your QR code in three looks, ready to print',
  `Withdrawals to your bank: ${formatNaira(WITHDRAWAL_FEE_COPY_MINOR)} each, taken from the amount`,
  'Your full tip history, and a CSV download',
  'Sign-in codes, recovery and security alerts',
  'Up to 3 social links',
  'Three animated covers that play once',
  'Your weekly report, and this week’s totals',
];

const faq = ({ freePercent, proPercent }: PlanFeePercents) => [
  {
    q: 'Can I cancel any time?',
    a: 'Yes. Pro stays on until the end of the month you paid for, then your page goes back to Free. No charge after that.',
  },
  {
    q: 'What happens if Pro ends or a payment doesn’t go through?',
    a: 'You get 3 days to pay. After that your page goes back to Free: Pro extras hide, and nothing is deleted. Your designs, links, amounts and settings are kept, and come back if you return to Pro.',
  },
  {
    q: 'Does Pro change what TipMe keeps?',
    a: `Yes. On Pro, TipMe keeps ${proPercent}% of each tip instead of ${freePercent}%, with payment processing included. The rate is set when a supporter sees the amount, so a tip already on its way keeps its rate. ${WITHDRAWAL_FEE_COPY} This is the same on both plans.`,
  },
  {
    q: 'Does the Pro badge mean TipMe checked me?',
    a: 'No. Pro is a paid plan. It shows a page is on Pro, not that TipMe checked who runs it.',
  },
  // Only while the list has something still being built.
  ...(GROUPS.some((group) => group.items.some((item) => item.coming))
    ? [
        {
          q: 'What does “Coming” mean?',
          a: 'We’re still building it. Pro members get each one when it’s ready, at no extra cost.',
        },
      ]
    : []),
];

const Tick = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <path
      d="M3.5 8.5l3 3 6-7"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * The page that sells Pro, built to the ProPage board. The price is never in this code: the offer
 * reads the one staff set. Until buying is switched on, the offer says Pro is coming soon to buy.
 * While the dashboard_poster switch is on (or for a person on the preview list who chose it), the
 * poster /pro (the public pages board's P1, 16 Dec 2026) draws the same offer and the same lists;
 * today's page otherwise, and on a failed read (getGivePosterOn, as /give).
 * Before either, the public_redesign switch: the home page's look (owner, 27 Dec 2026).
 */
export default async function ProPage() {
  const fees = await getPlanFees();
  if (await getPublicRedesignOn()) {
    const [{ SiteFrame }, { SitePro }] = await Promise.all([
      import('@/components/site/site-frame'),
      import('@/components/site/site-pro'),
    ]);
    return (
      <SiteFrame>
        <SitePro
          freePercent={fees.freePercent}
          proPercent={fees.proPercent}
          groups={GROUPS}
          keeps={freeKeeps(fees)}
          faq={faq(fees)}
        />
      </SiteFrame>
    );
  }
  if (await getGivePosterOn())
    return (
      <ProPoster
        freePercent={fees.freePercent}
        proPercent={fees.proPercent}
        groups={GROUPS}
        keeps={freeKeeps(fees)}
        faq={faq(fees)}
      />
    );
  return (
    <main id="main" tabIndex={-1} className="pro-sell marketing-page">
      <Container>
        <section className="pro-sell__hero" aria-labelledby="pro-title">
          <div>
            <p className="pro-sell__kicker">
              TipMe Pro <ProBadge />
            </p>
            <h1 id="pro-title" className="pro-sell__title">
              Grow your appreciation.
            </h1>
            <p className="pro-sell__lead">
              TipMe helps you receive appreciation. Pro helps it grow: a page
              that looks like you, numbers that make sense, and links that show
              where your tips come from.
            </p>
          </div>
          <ProOffer
            freePercent={fees.freePercent}
            proPercent={fees.proPercent}
          />
        </section>
      </Container>

      <section className="pro-sell__adds" aria-labelledby="pro-adds-title">
        <Container>
          <h2 id="pro-adds-title" className="pro-sell__h2">
            What Pro adds
          </h2>
          <div className="pro-sell__groups">
            {GROUPS.map((group) => (
              <div key={group.title} className="pro-sell__group">
                <h3>{group.title}</h3>
                <p className="pro-sell__group-line">{group.line}</p>
                <ul>
                  {group.items.map((item) => (
                    <li key={item.name}>
                      <strong>
                        {item.name}
                        {item.coming && (
                          <span className="pro-sell__soon">Coming</span>
                        )}
                      </strong>
                      <span>{item.detail}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Container>
      </section>

      <Container>
        <section className="pro-sell__free" aria-labelledby="pro-free-title">
          <h2 id="pro-free-title" className="pro-sell__h2">
            Free stays genuinely useful
          </h2>
          <p className="pro-sell__free-line">
            TipMe — Receive appreciation. These are never behind Pro.
          </p>
          <ul className="pro-sell__keep">
            {freeKeeps(fees).map((line) => (
              <li key={line}>
                <Tick />
                {line}
              </li>
            ))}
          </ul>
        </section>

        <section className="pro-sell__faq" aria-labelledby="pro-faq-title">
          <h2 id="pro-faq-title" className="pro-sell__h2">
            Questions
          </h2>
          <div>
            {faq(fees).map(({ q, a }) => (
              <details key={q} className="pro-sell__q">
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </Container>
    </main>
  );
}
