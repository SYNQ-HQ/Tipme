import type { CSSProperties, ReactNode } from 'react';
import { BUSINESS_NOTE_TAGS } from '@tipme/contracts';
import {
  SHARE_CAP_BPS,
  SHARE_NOTICE_DAYS,
  SHARE_OPTIONS_BPS,
} from '@tipme/domain';
import { CustomerDemo } from '@/components/business-marketing/customer-demo';
import { OnTodayDemo } from '@/components/business-marketing/on-today-demo';
import { ShareDemo } from '@/components/business-marketing/share-demo';
import { V2Tabs } from '@/components/marketing/v2-tabs';
import { IndigoQr } from '@/components/marketing/indigo-qr';
import { Arrow, Tick } from '@/components/marketing/v2-icons';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { marketingMetadata } from '@/lib/metadata';
import { BusinessInterestForm } from './business-interest-form';
import { CreateBusiness } from './create-business';
import { MarketingSheet } from '@/components/marketing/marketing-sheet';

export const metadata = marketingMetadata(
  'For businesses',
  'TipMe for businesses: customers tip the people who served them, and every tip goes to that person.',
  '/for-businesses',
);

/*
 * For businesses, in the marketing design system (9 Dec 2026). Every claim here is something the
 * business product does today (docs/superpowers/specs/2026-11-06-business-design.md and the
 * dashboard's Business sections). No money, prices, dates or approval words (marketing.spec.ts).
 * Team tips and table cards are not built, so they are not mentioned.
 */

// PLACEHOLDER (sample business, owner to approve): made up, used only inside the demos.
const SAMPLE_BUSINESS = 'Ada’s Kitchen';
const SAMPLE_LOCATION = 'Lekki';
const SAMPLE_PERSON = 'Chioma';

const delay = (d: string) => ({ '--d': d }) as CSSProperties;
const TAGS = BUSINESS_NOTE_TAGS.map((tag) => tag.label);
const SHARES = SHARE_OPTIONS_BPS.map((bps) => bps / 100);
const SHARE_CAP = SHARE_CAP_BPS / 100;

/** The hero's second part: the phone to press through, with the location code beside it. */
function Visual() {
  return (
    <div className="biz-visual v2-up" style={delay('.2s')}>
      <svg
        className="biz-visual__waves"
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
      <div className="biz-visual__code" aria-hidden="true">
        <div className="biz-visual__bounce">
          <IndigoQr className="biz-visual__qr" sizes="120px" />
          <span>One code per location</span>
        </div>
      </div>
      <div className="biz-visual__float">
        <CustomerDemo
          business={SAMPLE_BUSINESS}
          location={SAMPLE_LOCATION}
          tags={TAGS}
        />
      </div>
    </div>
  );
}

/** While TipMe for businesses is off: interest only, no pricing and no date (PageBusinesses). */
function ComingSoon() {
  return (
    <>
      <div className="biz-hero__copy">
        <span className="v2-kicker v2-up" style={delay('0s')}>
          For businesses
        </span>
        <h1
          id="businesses-title"
          className="biz-hero__title v2-up"
          style={delay('.08s')}
        >
          TipMe for businesses is on its way.
        </h1>
        <p className="biz-hero__lede v2-up" style={delay('.16s')}>
          We’re still building it. Leave your email and we’ll tell you when it’s
          ready.
        </p>
        <div className="v2-up" style={delay('.24s')}>
          <BusinessInterestForm />
        </div>
      </div>
      <Visual />
    </>
  );
}

/** On (BUSINESS_ENABLED): an invitation to create a business (owner's answer Q3, 6 Nov 2026). */
function Open({ signup }: { signup: boolean }) {
  return (
    <>
      <div className="biz-hero__copy">
        <span className="v2-kicker v2-up" style={delay('0s')}>
          For businesses
        </span>
        <h1
          id="businesses-title"
          className="biz-hero__title v2-up"
          style={delay('.08s')}
        >
          Let your customers tip your <em>team.</em>
        </h1>
        <p className="biz-hero__lede v2-up" style={delay('.16s')}>
          Customers scan one code at your place, find the person who served
          them, and tip them.
        </p>
        <div className="v2-up" style={delay('.24s')}>
          <CreateBusiness signup={signup} />
        </div>
      </div>
      <Visual />
    </>
  );
}

function Steps({
  label,
  steps,
}: {
  label: string;
  steps: readonly { title: string; text: string }[];
}) {
  return (
    <ol className="biz-steps" aria-label={label}>
      {steps.map((step, index) => (
        <li
          key={step.title}
          className={index === 2 ? 'biz-step biz-step--dark' : 'biz-step'}
        >
          <span
            className="biz-step__n"
            aria-hidden="true"
          >{`0${index + 1}`}</span>
          <h3>{step.title}</h3>
          <p>{step.text}</p>
        </li>
      ))}
    </ol>
  );
}

const CUSTOMERS = [
  {
    title: 'Scan the code',
    text: 'One code at your place opens your location’s page, with your name and the verified line on top.',
  },
  {
    title: 'Pick who served them',
    text: 'People on shift come first, with the first name and photo each person chooses to show.',
  },
  {
    title: 'Tip, then a kind word',
    text: 'They tip without an account. A note with one-tap tags comes after, and they can skip it.',
  },
] as const;
const TEAM = [
  {
    title: 'Join by invitation',
    text: 'Invite people by email, a one-time link or their TipMe username. They join with their own account.',
  },
  {
    title: 'Check in for the shift',
    text: 'People on shift are listed first on your location’s page. A manager can switch them on and off.',
  },
  {
    title: 'Tips are theirs',
    text: 'Each tip goes to the person tipped, in their own balance, unless they agree to share a part with you. If they leave, their balance and notes stay with them.',
  },
] as const;
const OWNERS = [
  {
    title: 'Add your business',
    text: 'Create it with your TipMe account, add your locations, and TipMe staff check the details before codes go live.',
  },
  {
    title: 'Print one code per place',
    text: 'Each location has its own code. When your team changes, the code stays the same.',
  },
  {
    title: 'See what people say',
    text: 'Tips and kind words by person, location and week, with managers for each location.',
  },
] as const;

function Rule({ children }: { children: ReactNode }) {
  return (
    <li>
      <Tick />
      <span>{children}</span>
    </li>
  );
}

// PLACEHOLDER (sample week, owner to approve): counts only, never amounts.
const WEEK = [
  { name: 'Chioma', count: 38 },
  { name: 'Efe', count: 27 },
  { name: 'Musa', count: 19 },
] as const;
const MOST = Math.max(...WEEK.map((w) => w.count));

function Product({ signup }: { signup: boolean }) {
  return (
    <>
      <section
        id="how"
        className="v2-container biz-how"
        aria-labelledby="biz-how-title"
      >
        <div className="biz-head">
          <div className="biz-head__title">
            <span className="v2-kicker">How it works</span>
            <h2 id="biz-how-title" className="v2-h2">
              One code. Every person <em>seen.</em>
            </h2>
          </div>
        </div>
        <V2Tabs
          id="biz-roles"
          label="See it as"
          tabs={[
            {
              value: 'customers',
              label: 'Your customers',
              panel: <Steps label="For your customers" steps={CUSTOMERS} />,
            },
            {
              value: 'team',
              label: 'Your team',
              panel: <Steps label="For your team" steps={TEAM} />,
            },
            {
              value: 'you',
              label: 'You',
              panel: <Steps label="For you" steps={OWNERS} />,
            },
          ]}
        />
      </section>

      <section className="biz-band" aria-labelledby="biz-see-title">
        <div className="v2-container">
          <div className="biz-head">
            <div className="biz-head__title">
              <span className="v2-kicker">Your dashboard</span>
              <h2 id="biz-see-title" className="v2-h2">
                Know who’s making people <em>smile.</em>
              </h2>
            </div>
            <p className="biz-head__line">
              Tips and kind words per person, by location and week. You see the
              counts and the notes, not what each person earned.
            </p>
          </div>
          <div className="biz-bento">
            <div className="biz-tile biz-tile--week">
              <p className="biz-tile__label">This week · tips</p>
              <ul className="biz-bars">
                {WEEK.map((w) => (
                  <li key={w.name}>
                    <span className="biz-bars__name">{w.name}</span>
                    <span className="biz-bars__track" aria-hidden="true">
                      <span
                        className="biz-bars__fill"
                        style={{ transform: `scaleX(${w.count / MOST})` }}
                      />
                    </span>
                    <span className="biz-bars__count">{w.count}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="biz-tile biz-tile--today">
              <p className="biz-tile__label">On today · try it</p>
              <OnTodayDemo />
            </div>
            <div className="biz-tile biz-tile--tags">
              <p className="biz-tile__label">Most mentioned</p>
              <ul className="biz-tags">
                {TAGS.map((tag, index) => (
                  <li key={tag} className={`biz-tag biz-tag--${index % 5}`}>
                    {tag}
                  </li>
                ))}
              </ul>
              <p className="biz-tile__quiet">
                Positive tags only. No star ratings.
              </p>
            </div>
            {/* PLACEHOLDER (sample note, owner to approve). */}
            <figure className="biz-tile biz-tile--note">
              <blockquote>
                “Chioma remembered my order from last week. Made my day.”
              </blockquote>
              <figcaption>A note for Chioma · Lekki</figcaption>
            </figure>
          </div>
        </div>
      </section>

      <section
        className="v2-container biz-share"
        aria-labelledby="biz-share-title"
      >
        <div className="biz-share__copy">
          <span className="v2-kicker">Share of tips</span>
          <h2 id="biz-share-title" className="v2-h2">
            A share, only if they <em>agree.</em>
          </h2>
          <p className="biz-share__lede">
            You can propose a part of what a person receives after TipMe’s fee.
            Nothing changes until they accept.
          </p>
          <ul className="biz-rules">
            <Rule>
              They always keep at least {100 - SHARE_CAP}% of what they receive.
            </Rule>
            <Rule>
              A change starts at least {SHARE_NOTICE_DAYS} days after you
              propose it, and only for tips after both of you agree.
            </Rule>
            <Rule>You never see who declined.</Rule>
          </ul>
        </div>
        <div className="biz-share__card">
          <ShareDemo
            options={SHARES}
            person={SAMPLE_PERSON}
            role="Server"
            business={SAMPLE_BUSINESS}
            noticeDays={SHARE_NOTICE_DAYS}
          />
        </div>
      </section>

      <section
        className="v2-container biz-trust-wrap"
        aria-labelledby="biz-trust-title"
      >
        <div className="biz-trust">
          <div className="biz-trust__copy">
            <span className="biz-badge">
              <svg
                viewBox="0 0 16 16"
                width="18"
                height="18"
                aria-hidden="true"
              >
                <path
                  d="M8 1l1.8 1.3 2.2-.1.7 2.1 1.8 1.3-.7 2.1.7 2.1-1.8 1.3-.7 2.1-2.2-.1L8 15l-1.8-1.3-2.2.1-.7-2.1-1.8-1.3.7-2.1-.7-2.1 1.8-1.3.7-2.1 2.2.1z"
                  fill="currentColor"
                />
                <path
                  d="M5.3 8.2l1.8 1.8 3.6-3.7"
                  fill="none"
                  stroke="#0B0B0B"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              Verified business
            </span>
            <h2 id="biz-trust-title" className="v2-h2">
              Built on <em>trust.</em>
            </h2>
            <p>
              TipMe checked this business’s name, address and contact. Your name
              and verified line sit above the people on every location page, so
              customers know the code is yours.
            </p>
          </div>
          <ul className="biz-trust__points">
            <li>
              <strong>Customers stay private.</strong> You never see a
              customer’s name or contact.
            </li>
            <li>
              <strong>Kind by design.</strong> Notes use positive tags, and a
              reported note is hidden.
            </li>
            <li>
              <strong>People own their tips.</strong> Staff join with their own
              account, and you can’t create one for them.
            </li>
          </ul>
        </div>
      </section>

      <section
        className="v2-container biz-cta-wrap"
        aria-labelledby="biz-cta-title"
      >
        <div className="biz-cta">
          <div className="biz-cta__copy">
            <h2 id="biz-cta-title" className="v2-h2">
              Bring TipMe to your <em>place.</em>
            </h2>
            <p>
              Start with one location. TipMe staff check your business before
              its codes go live.
            </p>
          </div>
          <a
            className="tm-button tm-button--primary tm-button--lg"
            href={
              signup ? '/sign-up?for=business' : '/dashboard/business/apply'
            }
          >
            Start with your business
            <Arrow />
          </a>
        </div>
      </section>
    </>
  );
}

/** Businesses. Which version shows is read per request. */
export default function ForBusinesses() {
  return (
    <main id="main" tabIndex={-1} className="v2-page biz-page marketing-page">
      <MarketingSheet page="for-businesses" />
      <section
        className="v2-container business-hero"
        aria-labelledby="businesses-title"
      >
        <ReleaseFlagsSlot fallback={<ComingSoon />}>
          {(flags) =>
            flags.business ? (
              <Open signup={flags.businessSignup} />
            ) : (
              <ComingSoon />
            )
          }
        </ReleaseFlagsSlot>
      </section>
      <ReleaseFlagsSlot>
        {(flags) => flags.business && <Product signup={flags.businessSignup} />}
      </ReleaseFlagsSlot>
    </main>
  );
}
