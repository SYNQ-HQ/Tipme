import type { CSSProperties } from 'react';
import {
  CURRENT_FEE_POLICY,
  STANDARD_TIP_PRESETS_MINOR,
  WITHDRAWAL_FEE_COPY_MINOR,
} from '@tipme/domain';
import { ProBadge } from '@tipme/ui';
import { ProOffer } from '@/components/marketing/pro-offer';
import { ProPhones } from '@/components/marketing/pro-phones';
import { ProSwitchDemo } from '@/components/marketing/pro-switch-demo';
import { Arrow, Tick } from '@/components/marketing/v2-icons';
import { formatNaira } from '@/lib/demo-amount';
import { WITHDRAWAL_FEE_COPY, type PlanFeePercents } from '@/lib/fee-share';
import { getPlanFees } from '@/lib/plan-fees-api';
import { marketingMetadata } from '@/lib/metadata';
import { MarketingSheet } from '@/components/marketing/marketing-sheet';

export const metadata = marketingMetadata(
  'Pro',
  'TipMe Pro: grow your appreciation. A page and QR code that look like you, your own tip amounts, up to 8 links, and more on the way.',
  '/pro',
);

type Item = { name: string; detail: string; coming?: true };

// The ProPage board (approved 11 Nov 2026). "Coming" comes off an item only when it ships to
// everyone on Pro: earnings, the recap, Campaigns and priority support shipped with #188.
const MIN_TIP = formatNaira(CURRENT_FEE_POLICY.minTipMinor);
const GROUPS: { title: string; line: string; icon: string; items: Item[] }[] = [
  {
    title: 'Personalise',
    line: 'Make your page and QR unmistakably yours.',
    // A brush.
    icon: 'M14.5 3.5l6 6-9 9H5.5v-6zM12 6l6 6M4 20.5c1.5 0 2.5-1 2.5-2.5',
    items: [
      {
        name: 'Every animated cover, in any colour',
        detail: 'Choose Slow loop or Plays once.',
      },
      {
        name: 'QR studio',
        detail:
          '30 Pro QR designs, and print formats like a counter card, poster or sticker.',
      },
      {
        name: 'Up to 8 links, one featured',
        detail:
          'In your order, with more sites such as your website, Telegram and LinkedIn.',
      },
      {
        name: 'Three username changes',
        detail: 'Your old username keeps leading to your page.',
      },
      {
        name: 'Your own tip amounts',
        detail: `1 to 4 amounts, your minimum (from ${MIN_TIP}) and the one your page starts on.`,
      },
      {
        name: 'Your thank-you',
        detail:
          'Card styles and your signature, and no TipMe invitation at the foot of your page.',
      },
    ],
  },
  {
    title: 'Understand',
    line: 'See how your appreciation is growing.',
    // Rising bars.
    icon: 'M4 20V13M10 20V9M16 20V5M3 20.5h18',
    items: [
      {
        name: 'Earnings analytics',
        detail: 'Week, month and year, your average tip, your best day.',
      },
      {
        name: 'Monthly recap',
        detail:
          'Your month in one card, ready to share. The naira total is off unless you switch it on.',
      },
      {
        name: 'Repeat supporters',
        detail: 'See who comes back, only if they chose to be recognised.',
        coming: true,
      },
    ],
  },
  {
    title: 'Grow',
    line: 'Find out what brings tips.',
    // A link.
    icon: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    items: [
      {
        name: 'Campaign links',
        detail:
          'A named link for each place you share, like “New single” or “Saturday gig”, with its own QR code.',
      },
      {
        name: 'Results per link',
        detail: 'Visits, tips and total for each link. Counts only, never who.',
      },
    ],
  },
  {
    title: 'Support',
    line: 'Help first, and new things first.',
    // A speech bubble.
    icon: 'M4 5h16v11H9l-5 4z',
    items: [
      {
        name: 'Priority support',
        detail: 'Your requests are answered first.',
      },
      {
        name: 'Early access',
        detail:
          'Try new features before everyone else. Switch it off any time.',
        coming: true,
      },
    ],
  },
];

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
  {
    q: 'What does “Coming” mean?',
    a: 'We’re still building it. Pro members get each one when it’s ready, at no extra cost.',
  },
];

/**
 * The page that sells Pro, built to the ProPage board. The price is never in this code: the offer
 * reads the one staff set. Until buying is switched on, the offer says Pro is coming soon to buy.
 */
const delay = (d: string) => ({ '--d': d }) as CSSProperties;
const naira = (minor: bigint) => formatNaira(Number(minor));
const STANDARD = STANDARD_TIP_PRESETS_MINOR.map(naira);
// Zainab's own amounts (owner, 3 Nov 2026), written short so ₦1,000,000 fits.
const OWN = ['₦100k', '₦500k', '₦1M'];

function Icon({ path }: { path: string }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

/**
 * The page that sells Pro (ProPage board), in the marketing design system (10 Dec 2026). The price
 * is never in this code: the offer reads the one staff set. Until buying is switched on, the offer
 * says Pro is coming soon to buy. The words are the board's; only the look changed, and the
 * Free/Pro switch shows only what the lists below say.
 */
export default async function ProPage() {
  const fees = await getPlanFees();
  return (
    <main id="main" tabIndex={-1} className="v2-page pro-page marketing-page">
      <MarketingSheet page="pro" />
      <section className="v2-container pro-hero" aria-labelledby="pro-title">
        <div className="pro-hero__copy">
          <p className="pro-hero__kicker v2-up" style={delay('0s')}>
            <span className="v2-kicker">TipMe Pro</span> <ProBadge />
          </p>
          <h1
            id="pro-title"
            className="pro-hero__title v2-up"
            style={delay('.08s')}
          >
            Grow your <em>appreciation.</em>
          </h1>
          <p className="pro-hero__lead v2-up" style={delay('.16s')}>
            TipMe helps you receive appreciation. Pro helps it grow: a page that
            looks like you, numbers that make sense, and links that show where
            your tips come from.
          </p>
          <div className="pro-rates v2-up" style={delay('.24s')}>
            <div className="pro-rate">
              <span className="pro-rate__plan">Free</span>
              <span className="pro-rate__pct">{fees.freePercent}%</span>
              <span className="pro-rate__per">per tip</span>
            </div>
            <span className="pro-rates__arrow" aria-hidden="true">
              →
            </span>
            <div className="pro-rate pro-rate--pro">
              <span className="pro-rate__plan">Pro</span>
              <span className="pro-rate__pct">{fees.proPercent}%</span>
              <span className="pro-rate__per">per tip</span>
            </div>
          </div>
        </div>

        <div className="pro-hero__phones v2-up" style={delay('.2s')}>
          <ProPhones own={OWN} />
        </div>
      </section>

      {/* The price, just under the hero: the offer on the purple panel, as before (10 Dec 2026). */}
      <section
        className="v2-container pro-price"
        id="pro-price"
        aria-labelledby="pro-price-title"
      >
        <div className="pro-price__copy">
          <span className="v2-kicker">The price</span>
          <h2 id="pro-price-title" className="v2-h2">
            One plan, <em>one price.</em>
          </h2>
          <p>
            Paid monthly. Cancel any time, and Pro stays on until the end of the
            month you paid for. Features still coming arrive at no extra cost.
          </p>
        </div>
        <div className="pro-stage">
          <svg
            className="pro-stage__waves"
            viewBox="0 0 400 500"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M-20 380 C80 300 160 440 260 340 S380 260 440 300"
              fill="none"
              stroke="#9B66FF"
              strokeWidth="40"
              strokeLinecap="round"
            />
            <path
              d="M-20 120 C60 60 140 160 240 90 S380 40 440 80"
              fill="none"
              stroke="#8A4DFC"
              strokeWidth="28"
              strokeLinecap="round"
            />
          </svg>
          {/* Three real Pro features, as tiles that drift around the offer. Decoration. */}
          <div className="pro-chip pro-chip--a" aria-hidden="true">
            <Icon path={GROUPS[1]!.icon} />
            Earnings analytics
          </div>
          <div className="pro-chip pro-chip--b" aria-hidden="true">
            <Icon path={GROUPS[2]!.icon} />
            Campaign links
          </div>
          <div className="pro-chip pro-chip--c" aria-hidden="true">
            <Icon path={GROUPS[0]!.icon} />
            30 Pro QR designs
          </div>
          <div className="pro-stage__offer">
            <ProOffer
              freePercent={fees.freePercent}
              proPercent={fees.proPercent}
            />
          </div>
        </div>
      </section>

      <section className="pro-switch-band" aria-labelledby="pro-switch-title">
        <div className="v2-container pro-switch-grid">
          <div className="pro-switch-copy">
            <span className="v2-kicker">See the difference</span>
            <h2 id="pro-switch-title" className="v2-h2">
              Flip the <em>switch.</em>
            </h2>
            <p>
              The same page on Free and on Pro. Everything that changes is in
              the lists below.
            </p>
          </div>
          <ProSwitchDemo standard={STANDARD} own={OWN} />
        </div>
      </section>

      <section
        className="v2-container pro-adds"
        aria-labelledby="pro-adds-title"
      >
        <div className="pro-head">
          <h2 id="pro-adds-title" className="v2-h2">
            What Pro adds
          </h2>
        </div>
        <div className="pro-groups">
          {GROUPS.map((group, index) => (
            <div key={group.title} className={`pro-group pro-group--${index}`}>
              <span className="pro-group__icon">
                <Icon path={group.icon} />
              </span>
              <h3>{group.title}</h3>
              <p className="pro-group__line">{group.line}</p>
              <ul>
                {group.items.map((item) => (
                  <li key={item.name}>
                    <strong>
                      {item.name}
                      {item.coming && (
                        <span className="pro-group__soon">Coming</span>
                      )}
                    </strong>
                    <span>{item.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section
        className="v2-container pro-free-wrap"
        aria-labelledby="pro-free-title"
      >
        <div className="pro-free">
          <div className="pro-free__copy">
            <h2 id="pro-free-title" className="v2-h2">
              Free stays genuinely useful
            </h2>
            <p>TipMe — Receive appreciation. These are never behind Pro.</p>
          </div>
          <ul className="pro-free__list">
            {freeKeeps(fees).map((line) => (
              <li key={line}>
                <Tick />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="v2-container pro-faq" aria-labelledby="pro-faq-title">
        <h2 id="pro-faq-title" className="v2-h2">
          Questions
        </h2>
        <div className="pro-faq__list">
          {faq(fees).map(({ q, a }) => (
            <details key={q} className="pro-q">
              <summary>
                {q}
                <span className="pro-q__mark" aria-hidden="true" />
              </summary>
              <div className="pro-q__a">
                <p>{a}</p>
              </div>
            </details>
          ))}
        </div>
      </section>

      <section
        className="v2-container pro-cta-wrap"
        aria-labelledby="pro-cta-title"
      >
        <div className="pro-cta">
          <div className="pro-cta__copy">
            <h2 id="pro-cta-title" className="v2-h2">
              Start free. <em>Grow</em> when you’re ready.
            </h2>
            <p>Your page is yours on Free. Pro is there when you want more.</p>
          </div>
          <div className="pro-cta__actions">
            {/* A plain link, unchanged: the @header/@footer slot catch-alls make this rule read every URL as a page. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              className="tm-button tm-button--inverse tm-button--lg"
              href="/sign-up"
            >
              Create your page
              <Arrow />
            </a>
            <a
              className="tm-button tm-button--quiet pro-cta__price"
              href="#pro-price"
            >
              See the price
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
