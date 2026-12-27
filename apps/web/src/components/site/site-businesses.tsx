import type { CSSProperties, ReactNode } from 'react';
import { Pill } from '@/components/landing/pill';
import { Sticker } from '@/components/landing/sticker';
import { StyledQr } from '@/components/landing/styled-qr';
import { SiteInterest } from './site-interest';

const QRS = [
  { style: 'round-heart', r: '-8deg' },
  { style: 'diamond', r: '4deg' },
  { style: 'square-t', r: '-3deg' },
] as const;

/** What the home page says Business has (components/landing/business-band.tsx), nothing more. */
const HAS = [
  'Branches',
  'Staff tip pages',
  'Split tips across staff',
  'Printed QR codes',
];

function Hero({
  title,
  lede,
  chips = false,
  children,
}: {
  title: string;
  lede: string;
  chips?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="wrap" id="top">
      <section
        className="biz st-biz"
        data-scene="base"
        aria-labelledby="businesses-title"
      >
        <Sticker
          kind="bell"
          style={{ top: -26, right: '5%', '--sr': '-8deg' } as CSSProperties}
        />
        <div className="bizcopy">
          <h1 id="businesses-title" className="st-h1 st-h1--big">
            {title}
          </h1>
          <p className="lede st-lede">{lede}</p>
          {chips && (
            <ul>
              {HAS.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
          <div className="qrs" aria-hidden="true">
            {QRS.map(({ style, r }) => (
              <div key={style} style={{ '--r': r } as CSSProperties}>
                <StyledQr style={style} seed={11} label="Placeholder QR code" />
              </div>
            ))}
          </div>
        </div>
        {children}
      </section>
    </div>
  );
}

/** For businesses in the home page's look: still being built (interest only, no price, no date). */
export function SiteBusinessesSoon() {
  return (
    <Hero
      title="TipMe for businesses is on its way."
      lede="We’re still building it. Leave your email and we’ll tell you when it’s ready."
    >
      <SiteInterest />
    </Hero>
  );
}

/** Open: an invitation to create a business, by today's two ways in. */
export function SiteBusinessesOpen({ signup }: { signup: boolean }) {
  return (
    <Hero
      title="Let your customers tip your team."
      lede="Customers scan one code at your place, find the person who served them, and tip them."
      chips
    >
      <div className="st-card rs" data-testid="create-business">
        <p className="st-card__big">Create your business on TipMe.</p>
        <p>
          Add your business and its first location with your own TipMe account.
          Then invite the people who work there.
        </p>
        <Pill
          href={signup ? '/sign-up?for=business' : '/dashboard/business/apply'}
          variant="purple"
        >
          Create your business
        </Pill>
        <p className="st-card__note">
          TipMe staff check your business’s name, address and contact before its
          codes go live.
        </p>
      </div>
    </Hero>
  );
}
