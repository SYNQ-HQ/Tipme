import { LegalPlaceholder } from '@/components/legal-placeholder';
import { ReferralSaved } from '@/components/referral-saved';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { previewMetadata } from '@/lib/metadata';

export const metadata = previewMetadata(
  'Privacy notice',
  'TipMe’s privacy notice is coming soon.',
  '/legal/privacy',
);

// The page waits for the public_redesign switch (kept 15 seconds per web instance), so it is rendered
// for each visit rather than from a shell that would pick a look before it knows.
export const instant = false;

export default async function PrivacyPlaceholder() {
  // The redesigned link page asks before it saves anything; the pages before it don't (/r/<code>).
  const linkAsks = await getPublicRedesignOn();
  return (
    <LegalPlaceholder
      title="Privacy notice"
      covers={[
        'Who is responsible for personal data, and how to contact them',
        'What is collected from payers and recipients, including page photos and covers, and why',
        'How long data is kept and how deletion works',
        'Which service providers process data, and where',
        'Recognising a returning supporter, only if they choose it, and how to stop',
        'Visit counts: what is counted, what is never stored, and how Global Privacy Control or Do Not Track stops it',
      ]}
    >
      {/* Business release 1 (plan B9 Task 24): what a business sees, written before it is turned on. */}
      <section aria-labelledby="business-tipping">
        <h2 id="business-tipping">If you tip at a business</h2>
        <p>
          When you tip someone through a business’s code on TipMe, the tip goes
          to that person, as any tip does. The business sees how many tips each
          person received, the tags and notes supporters chose to leave, and its
          busiest hours. Any count smaller than 3 shows as “Fewer than 3”, so a
          single tip can’t be picked out. A note you leave after paying shows
          with its date only, never the time.
        </p>
        <p>
          The business never sees your name, your contact details, your message
          to the person, the exact time you tipped or your payment reference.
          Your message stays private to the person you tipped. If the person or
          a manager reports a note, the business stops seeing it until TipMe
          reviews it.
        </p>
      </section>
      <section aria-labelledby="business-working">
        <h2 id="business-working">If you work at a business</h2>
        <p>
          Supporters at the business see the name you choose to show and, if you
          choose, your photo. The business sees how many tips you received each
          week, the tags and notes supporters left about you, and whether you
          are on shift. It sees your amounts only if you choose to share them,
          and only in a week with at least 3 tips. You can stop sharing at any
          time.
        </p>
        <p>
          When you leave, your name, your row and the notes about you disappear
          from the business’s view. The business keeps only its location’s
          totals. You can download where you have worked, and the notes written
          about you, from your settings.
        </p>
        <p>
          A business may show its logo on its public pages, beside your name and
          photo; its owners can remove it at any time.
        </p>
      </section>
      {/* Business release 2 (decisions log, 6 Nov 2026): what a share or a team tip shows to whom. */}
      <section aria-labelledby="business-shares">
        <h2 id="business-shares">Tips at a business</h2>
        <p>
          <strong>If you are tipping</strong> someone at a business that takes a
          share of their tips, you are told before you pay how much of what they
          receive goes to the business, and the business is named. If you tip
          the whole team, you are told how many people share it.
        </p>
        <p>
          <strong>If you work at a business,</strong> the business sees whether
          you accepted its share and what that share is. It never learns whether
          you declined: a proposal you said no to looks the same to the business
          as one with no change. A report you make about the business goes to
          TipMe only and is never shown to the business. The business sees the
          total of its share for a week, never the share of a single tip.
        </p>
        <p>
          The business does not see who tipped, their contact details or their
          message, for a shared tip or a team tip.
        </p>
      </section>
      {/* Referral links (spec 2026-12-08): written before the `referrals` switch is turned on. The
          device paragraph is for when `referral_device_match` is turned on; it stays off in
          production until the owner and a legal check say yes. */}
      <section aria-labelledby="referral-links">
        <h2 id="referral-links">Referral links</h2>
        <p>
          {linkAsks
            ? 'If you open a TipMe referral link, TipMe asks if it can remember it. If you say no, nothing is saved. If you say yes, TipMe saves'
            : 'If you open a TipMe referral link, TipMe saves'}{' '}
          a small cookie called tipme_ref in your browser for 30 days. It holds
          the code from the link, when you first opened it, and a signature, so
          it can’t be edited. If you open more than one link, the first link you
          open wins for those 30 days. If you then create an account, TipMe
          records who referred you, when your page went live and whether it
          reached the referral milestones, with a one-way code of your browser’s
          sign-in cookie. The person who shared the link sees counts. If the
          person who shared the link is a referral manager, TipMe has chosen
          them to bring in new people, and they also see your handle or business
          name and when you reached each stage; staff can export that list. They
          never see your amounts, your contact details or your tips.
        </p>
        <ReferralSaved />
        <p>
          Staff may see a flag on a referral that needs a closer look: for
          example when the two accounts used the same browser or device or share
          a bank account, when many accounts signed up through one link from one
          device in a day, when tips were refunded or disputed after the
          milestone, or when the account joined a business that was already
          verified. The person who shared the link is never told, and flags
          never block anyone. Referral records and flags have no fixed end date
          yet.
        </p>
        <p>
          TipMe doesn’t keep your IP address with any referral record. For
          referrals it is only used in a rate-limit counter that expires within
          a day, to slow down abuse. Like any request to TipMe, a request may
          also appear in TipMe’s request traces, which are used to fix problems;
          the code in a referral link is left out of them.
        </p>
        <p>
          <strong>When device recognition is turned on,</strong> TipMe also
          keeps a device mark: a one-way code made from your browser and system
          type, screen size and pixel density, colour depth, time zone and
          languages, the number of processor cores, memory size and touch
          points, your graphics card’s name, and how your browser draws a hidden
          test image and processes a silent test tone, so a referral can still
          be remembered if the cookie is cleared. The raw signals are never
          stored, only the code. Device marks expire 30 days after you first
          opened the link, and TipMe deletes expired marks every day whether
          device recognition is on or not. The same code is also kept with your
          sign-in sessions and with the referral record, and those have no fixed
          end date yet; turning device recognition off stops new codes but does
          not remove the ones already kept.
        </p>
        <p>
          Everything in this section is provisional until D-07 and a legal
          check.
        </p>
      </section>
      {/* The bot check on sign-in codes (#568): the owner's words of 22 Dec 2026, published before
          `sign_in_bot_check` is turned on in production. */}
      <section aria-labelledby="bot-check">
        <h2 id="bot-check">
          Checking for bots when you ask for a sign-in code
        </h2>
        <p>
          When you ask for a sign-in or sign-up code, we use Cloudflare
          Turnstile to check that the request comes from a person and not a bot.
          Cloudflare receives technical details from your browser, such as your
          IP address, browser type and the website you are on, and tells us
          whether the check passed. Cloudflare uses these details to detect bots
          and, for its own purposes, to improve that detection. We don’t send
          Cloudflare your email address. This runs only on the pages where you
          ask for a code. See{' '}
          <a href="https://www.cloudflare.com/turnstile-privacy-policy/">
            Cloudflare’s Turnstile privacy notice
          </a>
          .
        </p>
      </section>
      {/* Measurement (ADR-0010 amendment): what is kept with a paid tip. The owner's words of
          22 Dec 2026, published with the server part. */}
      <section aria-labelledby="when-you-tip">
        <h2 id="when-you-tip">When you tip</h2>
        <p>
          We keep whether a tip was paid by card or bank transfer, when our
          payment partner tells us. This is part of the payment record. We don’t
          receive your full card number.
        </p>
        <p>
          For 90 days we also keep three things beside the tip: whether the
          amount was already selected, tapped or typed; how you reached the
          page, such as a QR code or Instagram; and whether you used a phone or
          a computer. We use them to improve TipMe. The person you tip doesn’t
          see them. We don’t keep your IP address, browser details or a visit
          number with them. After 90 days only daily totals remain.
        </p>
        <p>
          If your browser sends Global Privacy Control or Do Not Track, we don’t
          keep these three things.
        </p>
      </section>
      {/* Measurement: what a share or a QR download records. The owner's words of 22 Dec 2026. */}
      <section aria-labelledby="when-you-share">
        <h2 id="when-you-share">When you share your page</h2>
        <p>
          When you share or copy your link, or download or print your QR code,
          we record that it happened and for which page. We don’t record where
          you shared it or who you shared it with. These records are kept for 90
          days, then only totals remain. Global Privacy Control or Do Not Track
          stops this too.
        </p>
        <p>
          This section and the one above are provisional until D-07 and a legal
          check.
        </p>
      </section>
    </LegalPlaceholder>
  );
}
