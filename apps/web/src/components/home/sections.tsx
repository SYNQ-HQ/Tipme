/**
 * The homepage's sections (redesign of 9 Dec 2026; the design is
 * docs/design/redesign/boards/HomepageV2.dc.html; the hero was simplified on 10 Dec 2026). All server
 * HTML: the headline, the claim field, the steps and the prices never wait for client JavaScript.
 * The three client islands are the hero cards (hero-cards.tsx), the steps tabs (how-tabs.tsx) and
 * the marquee's off-screen pause.
 *
 * Copy is the design's, except where noted. Lines the owner still has to approve are marked
 * PLACEHOLDER; they are listed in docs/agent/HANDOFF.md.
 */
import Image from 'next/image';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { CURRENT_FEE_POLICY, STANDARD_TIP_PRESETS_MINOR } from '@tipme/domain';
import { formatNaira } from '@/lib/demo-amount';
import { DEFAULT_PLAN_FEE_PERCENTS } from '@/lib/fee-share';
import { PlanFeePercent } from '@/components/plan-fee-percent';
import {
  GetTippedWords,
  ReleaseFlagsSlot,
} from '@/components/release-flags-slot';
import { IndigoQr } from '@/components/marketing/indigo-qr';
import { Arrow, Tick } from '@/components/marketing/v2-icons';

export { Arrow, Tick };
import { HeroCards } from './hero-cards';
import { HowTabs } from './how-tabs';
import { OffscreenPause } from './offscreen-pause';

/** The smallest tip, from the fee policy, for the sentence that states it. */
export const MINIMUM_TIP_TEXT = formatNaira(CURRENT_FEE_POLICY.minTipMinor);

function TickDisc() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="10" fill="#EFE7FF" />
      <path
        d="M6 10.5l2.5 2.5L14 7.5"
        fill="none"
        stroke="#7A32F9"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Spark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M6 0l1.4 4.6L12 6 7.4 7.4 6 12 4.6 7.4 0 6l4.6-1.4z"
        fill="currentColor"
      />
    </svg>
  );
}

/* ---- Hero ----------------------------------------------------------------------------------- */

/** A round example photo for a hero card. Zainab's is on screen first, so it loads eagerly. */
const photo = (who: string, eager = false) => (
  <Image
    src={`/portraits/${who}.webp`}
    alt=""
    width={92}
    height={92}
    sizes="80px"
    className="home-photo"
    {...(eager ? { loading: 'eager' as const } : {})}
  />
);

/** A hero card's cover picture, filling the band above the photo. */
const cover = (src: string, eager = false) => (
  <Image
    src={src}
    alt=""
    fill
    sizes="300px"
    className="home-photo"
    {...(eager ? { loading: 'eager' as const } : {})}
  />
);

/**
 * The three example pages and the QR. Ada, Zainab and Tobi are TipMe's own example people, with
 * their photos and covers; the side cards show the standard amounts every Free page has.
 */
export function HeroVisual() {
  return (
    <HeroCards
      adaPhoto={photo('ada')}
      adaCover={cover('/covers/sunburst.webp')}
      zainabPhoto={photo('zainab', true)}
      zainabCover={cover('/illustrations/zainab-sunlit-wall.webp', true)}
      tobiPhoto={photo('tobi')}
      tobiCover={cover('/covers/waveform.webp')}
      qr={<IndigoQr className="home-qr" sizes="150px" />}
      amounts={STANDARD_TIP_PRESETS_MINOR.map((minor) =>
        formatNaira(Number(minor)),
      )}
    />
  );
}

/* ---- Built for ------------------------------------------------------------------------------ */

const ROW_A = [
  'Streamers',
  'DJs',
  'Content creators',
  'Barbers',
  'Waiters',
  'Musicians',
  'Writers',
  'Hairstylists',
] as const;
const ROW_B = [
  'Bartenders',
  'Drivers',
  'Comedians',
  'Podcasters',
  'Photographers',
  'Dancers',
  'Tour guides',
  'Makeup artists',
] as const;

// Purple/white, yellow/ink, ink/white, pink/ink, lilac/deep purple, navy/white (the colours are in
// home.css as .home-chip--0 to 5) and these tilts, in degrees.
const TILTS = [-3, 2, -1, 3, -2, 1] as const;

/**
 * One row of the marquee. The track holds the list four times so each half of it is wider than any
 * screen; it slides by half its width, so the loop has no seam. Only the first copy is read out.
 * Colour and tilt follow the position in the list, not in the track, so both halves are identical
 * (the design's own colours drifted by a copy, which would jump at the seam).
 */
function Row({
  items,
  shift,
  reverse,
  label,
}: {
  items: readonly string[];
  shift: number;
  reverse?: boolean;
  label: string;
}) {
  return (
    <div className="home-row">
      <div className={reverse ? 'home-marq home-marq--rev' : 'home-marq'}>
        {[0, 1, 2, 3].map((copy) => (
          <ul
            key={copy}
            className="home-set"
            {...(copy === 0
              ? { 'aria-label': label }
              : { 'aria-hidden': true as const })}
          >
            {items.map((item, index) => (
              <li
                key={item}
                className={`home-chip home-chip--${(index + shift) % 6}`}
                style={
                  {
                    '--tilt': `${TILTS[(index + shift) % 6]}deg`,
                  } as React.CSSProperties
                }
              >
                <Spark />
                {item}
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}

export function BuiltFor() {
  return (
    <section id="who" className="home-built" aria-labelledby="built-title">
      <OffscreenPause targetId="who" />
      <div className="v2-container home-built__head">
        <div className="home-section-head__title">
          <span className="v2-kicker">Built for</span>
          <h2 id="built-title" className="v2-h2">
            Anyone who <em>shows up.</em>
          </h2>
        </div>
        <p className="home-built__line">
          If people already love what you do, now they have an easy way to show
          it.
        </p>
      </div>
      <div className="home-rows">
        <Row
          items={ROW_A}
          shift={0}
          label="Who TipMe is built for, first row"
        />
        <Row
          items={ROW_B}
          shift={3}
          reverse
          label="Who TipMe is built for, second row"
        />
      </div>
    </section>
  );
}

/* ---- How it works --------------------------------------------------------------------------- */

function Steps({
  label,
  steps,
}: {
  label: string;
  steps: readonly { title: string; text: string }[];
}) {
  return (
    <ol className="home-steps" aria-label={label}>
      {steps.map((step, index) => (
        <li
          key={step.title}
          className={index === 2 ? 'home-step home-step--dark' : 'home-step'}
        >
          {/* The list already numbers its steps. */}
          <span className="home-step__n" aria-hidden="true">
            {`0${index + 1}`}
          </span>
          <h3>{step.title}</h3>
          <p>{step.text}</p>
        </li>
      ))}
    </ol>
  );
}

// PLACEHOLDER (owner to approve): the "If you’re tipping" texts are the designer's. The old home
// said on its third step that the supporter confirms on the payment partner's page; this copy does
// not, and it promises a note back.
const TIPPED = [
  {
    title: 'Make it yours',
    text: 'Claim your link, add your face, pick a cover and set the amounts people see first.',
  },
  {
    title: 'Share it anywhere',
    text: 'Put your QR on the counter, the DJ booth or the stream overlay, and your link in your bio.',
  },
  {
    title: 'Get your tips',
    text: 'See every tip and every note as it lands, then withdraw to your bank.',
  },
] as const;
const TIPPING = [
  {
    title: 'Scan or tap',
    text: 'Point your camera at their QR or open their link. No app, no account.',
  },
  {
    title: 'Pick an amount',
    text: 'Tap a suggested amount, add a few kind words if you like.',
  },
  {
    title: 'Get a thank-you',
    text: 'Pay in a few taps and receive a personal note back from the person you tipped.',
  },
] as const;

export function HowItWorks() {
  return (
    <section
      id="how-it-works"
      className="v2-container home-how"
      aria-labelledby="how-title"
    >
      <HowTabs
        tipped={<Steps label="Steps if you get tipped" steps={TIPPED} />}
        tipping={<Steps label="Steps if you’re tipping" steps={TIPPING} />}
      />
    </section>
  );
}

/* ---- Notes and currencies ------------------------------------------------------------------- */

const CURRENCIES = [
  { symbol: '$', code: 'USD' },
  { symbol: '€', code: 'EUR' },
  { symbol: '£', code: 'GBP' },
  { symbol: '₦', code: 'NGN' },
] as const;

export function FeaturePanels() {
  return (
    <section className="v2-container home-features">
      <div className="home-panel-card home-panel-card--lilac">
        <div className="home-panel-card__copy">
          <h2 className="v2-h3">
            More than money. <em>A thank-you.</em>
          </h2>
          <p>
            Every tip can carry a note, and you can send one back. That’s the
            part people remember.
          </p>
        </div>
        {/* PLACEHOLDER (sample note): utee's photo is not supplied yet. The circle holds a letter
            until the owner sends it. `@utee` is in RESERVED_HANDLES so the printed address never
            leads to a stranger (test/example-handles.test.mjs). */}
        <figure className="home-note">
          <div className="home-note__head">
            <span
              className="home-avatar home-avatar--note"
              data-placeholder="utee-photo"
              aria-hidden="true"
            >
              u
            </span>
            <div>
              <figcaption className="home-note__from">
                A note from utee
              </figcaption>
              <div className="home-note__role">
                Content creator · Video editor
              </div>
            </div>
          </div>
          <blockquote>
            “Thank you for watching my edits. It means a lot to me.”
          </blockquote>
          <div className="home-note__link">usetipme.xyz/@utee</div>
        </figure>
      </div>

      <div className="home-panel-card home-panel-card--black">
        <div className="home-panel-card__copy">
          <h2 className="v2-h3">
            Fans abroad? <em>No wahala.</em>
          </h2>
          <p>
            Receive tips from anywhere in the currency people already use. You
            see it all in one place.
          </p>
        </div>
        <ul className="home-currencies" aria-label="Currencies you can receive">
          {CURRENCIES.map((currency) => (
            <li key={currency.code} className="home-currency">
              <span className="home-currency__symbol" aria-hidden="true">
                {currency.symbol}
              </span>
              <span className="home-currency__code">{currency.code}</span>
            </li>
          ))}
          <li className="home-currency home-currency--wide">
            <span className="home-currency__symbol" aria-hidden="true">
              <svg width="30" height="30" viewBox="0 0 30 30" fill="none">
                <circle
                  cx="15"
                  cy="15"
                  r="12"
                  stroke="currentColor"
                  strokeWidth="2.4"
                />
                <circle cx="15" cy="15" r="5" fill="currentColor" />
              </svg>
            </span>
            <span className="home-currency__code">Stablecoins</span>
          </li>
        </ul>
      </div>
    </section>
  );
}

/* ---- For businesses ------------------------------------------------------------------------- */

/**
 * The business button follows the business sign-up flag, as the hero's line did: with it on, the
 * business path of sign-up; off, the page that says what is coming, never a sign-up that is not open.
 */
function BusinessStart() {
  return (
    <ReleaseFlagsSlot
      fallback={
        <Link className="tm-button tm-button--continue" href="/for-businesses">
          See TipMe for businesses
          <Arrow />
        </Link>
      }
    >
      {(flags) =>
        flags.businessSignup ? (
          <Link
            className="tm-button tm-button--continue"
            href="/sign-up?for=business"
          >
            Start with your business
            <Arrow />
          </Link>
        ) : (
          <Link
            className="tm-button tm-button--continue"
            href="/for-businesses"
          >
            See TipMe for businesses
            <Arrow />
          </Link>
        )
      }
    </ReleaseFlagsSlot>
  );
}

export function BusinessSection() {
  return (
    <section
      id="business"
      className="home-business"
      aria-labelledby="business-title"
    >
      <div className="v2-container home-business__grid">
        <div className="home-business__copy">
          <span className="v2-kicker">For businesses</span>
          <h2 id="business-title" className="v2-h2">
            One QR per place. Tips go straight to your team.
          </h2>
          <p className="home-business__lede">
            Restaurants, salons, lounges and hotels: set up every location in
            minutes. Guests scan, tip, and your staff get paid without cash
            changing hands.
          </p>
          {/* PLACEHOLDER (owner to approve): "Tips reach the staff on shift". */}
          <ul className="home-business__list">
            {[
              'A QR code for each branch or counter',
              'Tips reach the staff on shift',
              'Every tip and note visible in one dashboard',
            ].map((line) => (
              <li key={line}>
                <TickDisc />
                {line}
              </li>
            ))}
          </ul>
          <BusinessStart />
        </div>

        {/* PLACEHOLDER (sample data, owner to approve): the branch name, the day's total, the tip
            and note counts, and the three staff names and amounts. A picture of the dashboard,
            hidden from assistive technology. */}
        <div
          className="home-mock"
          aria-hidden="true"
          data-placeholder="business-sample-data"
        >
          <div className="home-mock__branch">
            <span>Lekki branch</span>
            <span className="home-mock__qr">
              <svg width="56" height="56" viewBox="0 0 21 21">
                <path
                  d="M0 0h7v7H0zM2 2v3h3V2zM14 0h7v7h-7zM16 2v3h3V2zM0 14h7v7H0zM2 16v3h3v-3z"
                  fill="#FFFFFF"
                  fillRule="evenodd"
                />
                <rect x="9" y="9" width="3" height="3" fill="#FFFFFF" />
                <rect x="15" y="15" width="4" height="4" fill="#FFFFFF" />
              </svg>
            </span>
          </div>
          <div className="home-mock__today">
            <span>Today</span>
            <div>
              <div className="home-mock__total money">₦184,000</div>
              <div className="home-mock__count">42 tips · 11 notes</div>
            </div>
          </div>
          <div className="home-mock__staff">
            {[
              ['Chioma', 'Server', '₦10,000'],
              ['Musa', 'Barista', '₦5,000'],
              ['Efe', 'Bartender', '₦2,000'],
            ].map(([name, role, amount]) => (
              <div key={name} className="home-mock__person">
                <span>
                  <strong>{name}</strong> · {role}
                </span>
                <span className="money home-mock__amount">{amount}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---- Pricing -------------------------------------------------------------------------------- */

/* The shares are TipMe's live ones, read on the server; until they are read, the coded defaults
   stand in, so the figure never shifts. */
export function Pricing() {
  return (
    <section
      id="pricing"
      className="v2-container home-pricing"
      aria-labelledby="pricing-title"
    >
      <div className="home-pricing__head">
        <span className="v2-kicker">Pricing</span>
        <h2 id="pricing-title" className="v2-h2">
          Honest, simple fees.
        </h2>
        <p>
          No monthly lock-in to get started. Our fee covers payment processing.
          You keep the rest.
        </p>
      </div>
      <div className="home-plans">
        <div className="home-plan">
          <h3 className="home-plan__name">Free</h3>
          <div>
            <span className="home-plan__figure">
              <Suspense fallback={DEFAULT_PLAN_FEE_PERCENTS.freePercent}>
                <PlanFeePercent plan="free" />
              </Suspense>
              %
            </span>
            <span className="home-plan__unit">per tip</span>
          </div>
          <p>Your link, your QR, every tip and note.</p>
          <Link className="tm-button tm-button--outline" href="/sign-up">
            Start free
          </Link>
        </div>
        <div className="home-plan home-plan--pro">
          <div className="home-plan__top">
            <h3 className="home-plan__name">
              <Spark size={14} /> Pro
            </h3>
            <span className="home-plan__tag">Lower fee</span>
          </div>
          <div>
            <span className="home-plan__figure">
              <Suspense fallback={DEFAULT_PLAN_FEE_PERCENTS.proPercent}>
                <PlanFeePercent plan="pro" />
              </Suspense>
              %
            </span>
            <span className="home-plan__unit">per tip</span>
          </div>
          <p>Everything in Free, a Pro badge and a lower fee on every tip.</p>
          <Link className="tm-button tm-button--continue" href="/pro">
            Go Pro
          </Link>
        </div>
      </div>
      <p className="home-pricing__min">
        The smallest tip is <span className="money">{MINIMUM_TIP_TEXT}</span>.
      </p>
    </section>
  );
}

/* ---- Call to action ------------------------------------------------------------------------- */

export function CtaBand(): ReactNode {
  return (
    <section className="v2-container home-cta-wrap" aria-labelledby="cta-title">
      <div className="home-cta">
        <svg
          className="home-cta__heart"
          width="320"
          height="300"
          viewBox="0 0 34 30"
          aria-hidden="true"
        >
          <path
            d="M17 28 C6 20 1 14 1 8.5 A7.5 7.5 0 0 1 17 6 A7.5 7.5 0 0 1 33 8.5 C33 14 28 20 17 28Z"
            fill="none"
            stroke="#2A1650"
            strokeWidth="3"
          />
        </svg>
        <div className="home-cta__copy">
          <h2 id="cta-title" className="v2-h2 v2-h2--cta">
            Appreciation goes a long way.
          </h2>
          <p>
            Claim your link today. It’s free, and your first tip could land
            tonight.
          </p>
        </div>
        <Link
          className="tm-button tm-button--primary tm-button--lg"
          href="/sign-up"
        >
          <GetTippedWords />
          <Arrow />
        </Link>
      </div>
    </section>
  );
}
