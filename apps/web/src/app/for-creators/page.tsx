import { Suspense, type CSSProperties } from 'react';
import { withdrawalMinimumMinor } from '@tipme/domain';
import { ActionLink } from '@tipme/ui';
import { Arrow, Tick } from '@/components/marketing/v2-icons';
import { WhereYouMeetPeople } from '@/components/marketing/where-you-meet-people';
import { PlanFeePercent } from '@/components/plan-fee-percent';
import { formatNaira } from '@/lib/demo-amount';
import {
  DEFAULT_PLAN_FEE_PERCENTS,
  WITHDRAWAL_FEE_COPY,
} from '@/lib/fee-share';
import { marketingMetadata } from '@/lib/metadata';
import { MarketingSheet } from '@/components/marketing/marketing-sheet';

export const metadata = marketingMetadata(
  'For individuals',
  'For barbers, drivers, streamers and creators: one personal link or QR code that makes it easy for people to tip you.',
  '/for-creators',
);

const MIN_WITHDRAWAL = formatNaira(Number(withdrawalMinimumMinor()));

const delay = (d: string) => ({ '--d': d }) as CSSProperties;

// The words of the PageCreators board, set as the four places a person already meets people.
const USES = [
  {
    title: 'If you work with people',
    text: 'Keep a printed QR on your counter, mirror or car seat, or send your link after a job well done.',
  },
  {
    title: 'If you stream',
    text: 'Show your QR on screen and pin your link, so viewers can tip you while you’re live.',
  },
  {
    title: 'If you post',
    text: 'One link goes in your bio and captions.',
  },
  {
    title: 'If you hit a milestone',
    text: 'Share it on your page and people can add to the celebration.',
  },
] as const;

/**
 * Individuals, in the marketing design system of the homepage (marketing-v2.css, 9 Dec 2026). The
 * words are the page's own; only the look changed. Server HTML; the demo is the one client island.
 */
export default function ForCreators() {
  return (
    <main
      id="main"
      tabIndex={-1}
      className="v2-page creators-page marketing-page"
    >
      <MarketingSheet page="for-creators" />
      <section
        className="v2-container creators-hero"
        aria-labelledby="creators-title"
      >
        <div className="creators-hero__copy">
          <span className="v2-kicker v2-up" style={delay('0s')}>
            For individuals
          </span>
          <h1
            id="creators-title"
            className="creators-hero__title v2-up"
            style={delay('.08s')}
          >
            People already want to <em>tip you.</em>
          </h1>
          <p className="creators-hero__lede v2-up" style={delay('.16s')}>
            Barbers, drivers, streamers, creators: put your link in your bio or
            your QR code on the counter. People tip in a few taps, without an
            account, and you read every note.
          </p>
          <div className="creators-hero__actions v2-up" style={delay('.24s')}>
            <ActionLink variant="continue" size="lg" href="/sign-up">
              Claim your username
              <Arrow />
            </ActionLink>
          </div>
          <ul className="creators-checks v2-up" style={delay('.32s')}>
            {[
              'Free to start',
              'No account needed to tip',
              'Withdraw to your bank',
            ].map((line) => (
              <li key={line}>
                <Tick />
                {line}
              </li>
            ))}
          </ul>
        </div>
        <div className="creators-stage v2-up" style={delay('.2s')}>
          <svg
            className="creators-stage__waves"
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
          <WhereYouMeetPeople />
        </div>
      </section>

      <section className="creators-uses" aria-labelledby="creators-uses-title">
        <div className="v2-container">
          <div className="creators-uses__head">
            <span className="v2-kicker">Where it fits</span>
            <h2 id="creators-uses-title" className="v2-h2">
              Made for how you already <em>show up.</em>
            </h2>
          </div>
          <ol className="creators-uses__grid">
            {USES.map((use, index) => (
              <li
                key={use.title}
                className={
                  index === USES.length - 1
                    ? 'creators-use creators-use--dark'
                    : 'creators-use'
                }
              >
                {/* The list already numbers them. */}
                <span className="creators-use__n" aria-hidden="true">
                  {`0${index + 1}`}
                </span>
                <h3>{use.title}</h3>
                <p>{use.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section
        className="v2-container creators-cta-wrap"
        aria-labelledby="creators-band-title"
      >
        <div className="creators-cta">
          <svg
            className="creators-cta__heart"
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
          <div className="creators-cta__copy">
            <h2 id="creators-band-title" className="v2-h2">
              Your name, <em>your page.</em>
            </h2>
            <p>
              Free to start. TipMe keeps{' '}
              <Suspense fallback={DEFAULT_PLAN_FEE_PERCENTS.freePercent}>
                <PlanFeePercent plan="free" />
              </Suspense>
              % of each tip, payment processing included, and you withdraw to
              your bank from <span className="money">{MIN_WITHDRAWAL}</span>, or
              take your whole balance if it is less. {WITHDRAWAL_FEE_COPY}
            </p>
          </div>
          <ActionLink variant="primary" size="lg" href="/sign-up">
            Claim your username
            <Arrow />
          </ActionLink>
        </div>
      </section>
    </main>
  );
}
