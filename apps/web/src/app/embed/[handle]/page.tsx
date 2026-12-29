import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { embedOptions, firstNameOf, type EmbedOptions } from '@tipme/contracts';
import {
  EmbedButtonOff,
  EmbedCard,
  EmbedSay,
  EmbedWho,
} from '@/components/embed/embed-pieces';
import {
  API_ORIGIN as BROWSER_API_ORIGIN,
  avatarSource,
} from '@/lib/avatar-source';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { getDeveloperApiOn } from '@/lib/embed/developer-api-switch';
import { getPaymentMode } from '@/lib/payment-mode-api';
import { profileTippingClosed } from '@/lib/payment-mode';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { loadPublicProfile } from '@/lib/profiles-api';
import { amountOptions } from '@/lib/tip-amounts';
import { EmbedWidget } from '@/components/embed/embed-widget';
import '../embed.css';

// It asks the API whether the developer API is open and reads the page, per request.
export const instant = false;

export const metadata: Metadata = {
  title: 'Tip on TipMe',
  robots: { index: false, follow: false },
};

type Props = {
  params: Promise<{ handle: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// Inside a frame the page is transparent and shows the button or card alone (embed.css).
// Comparing windows is allowed across origins; nothing is read from the host page.
const FRAMED_CHECK =
  "if(window.top!==window.self)document.documentElement.classList.add('tm-framed')";

/**
 * /embed/<handle> (public API step 7, board B3): the only page any website may frame. One button,
 * badge or card, nothing else: no cookies, no storage, no analytics, no third-party code. It never
 * takes payment: a tap opens the normal tip page. 404 while the developer API is closed. Old
 * handles are not followed, and every bad query value falls back to its default.
 */
export default async function EmbedPage({ params, searchParams }: Props) {
  if (!(await getDeveloperApiOn())) notFound();
  const { handle: asked } = await params;
  const query = await searchParams;
  const profile = await loadPublicProfile(asked);
  const live =
    profile !== null &&
    profile !== 'unreachable' &&
    !('movedTo' in profile) &&
    !('notSetUp' in profile)
      ? profile
      : null;
  const amounts = amountOptions(live?.tipAmounts);
  const options: EmbedOptions = embedOptions(query, {
    displayName: live?.displayName ?? asked,
    presetsMinor: amounts.presets.map((p) => p.minor),
  });
  const dark = options.theme === 'dark';
  const fresh = await getPublicRedesignOn();

  let body;
  if (!live) {
    const line =
      profile === 'unreachable'
        ? 'TipMe can’t show this page right now. Try again later.'
        : 'This TipMe page isn’t live. If you own this site, check the handle in your snippet.';
    const big =
      profile === 'unreachable' ? 'Tips are paused here.' : 'No tip page here.';
    body =
      options.style === 'card' ? (
        <EmbedCard dark={dark} fresh={fresh}>
          <EmbedSay big={big} line={line} />
        </EmbedCard>
      ) : (
        <EmbedButtonOff>{big}</EmbedButtonOff>
      );
  } else {
    const mode = await getPaymentMode();
    const takesTips =
      paymentModeCopy(mode).payable &&
      !profileTippingClosed(mode, live) &&
      live.acceptingTips !== false;
    const firstName = firstNameOf(live.displayName);
    const photo = live.avatarPath
      ? (avatarSource(live.avatarPath, live.displayName, BROWSER_API_ORIGIN)
          ?.src ?? null)
      : null;
    if (!takesTips)
      body =
        options.style === 'card' ? (
          <EmbedCard
            dark={dark}
            fresh={fresh}
            who={
              <EmbedWho
                displayName={live.displayName}
                handle={live.handle}
                photo={photo}
              />
            }
          >
            <EmbedSay
              big="Tips are paused here."
              line={`${firstName} isn’t taking tips right now. Try again later.`}
            />
          </EmbedCard>
        ) : (
          <EmbedButtonOff>Tips are paused here.</EmbedButtonOff>
        );
    else {
      const start =
        amounts.defaultMinor !== null &&
        options.amountsMinor.includes(amounts.defaultMinor)
          ? amounts.defaultMinor
          : (options.amountsMinor[0] ?? amounts.minMinor);
      body = (
        <EmbedWidget
          style={options.style}
          colour={options.colour}
          label={options.label}
          handle={live.handle}
          displayName={live.displayName}
          firstName={firstName}
          photo={photo}
          amountsMinor={options.amountsMinor}
          startMinor={start}
          tag={options.tag}
          dark={dark}
          fresh={fresh}
        />
      );
    }
  }

  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: FRAMED_CHECK }} />
      <style>{`.site-header,.site-footer,.skip-link,.update-notice{display:none!important}`}</style>
      <div className={`bemb${dark ? ' dk' : ''}`}>
        <main id="main" className="be-mid">
          {body}
        </main>
        <footer className="be-ft">
          <span className="tw-wm" role="img" aria-label="TipMe">
            tip<span>me</span>
          </span>
          <Link href="/legal/privacy" prefetch={false}>
            How TipMe handles your data
          </Link>
        </footer>
      </div>
    </>
  );
}
