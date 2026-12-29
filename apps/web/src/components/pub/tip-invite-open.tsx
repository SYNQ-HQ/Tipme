'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MyTipInvite, OpenedTipInvite } from '@tipme/contracts';
import { isTipInviteCode, shortInviteName } from '@tipme/contracts/tip-invite';
import { Money } from '@/components/money';
import { joinInvite, openInvite, reportInvite } from '@/lib/tip-invites/api';
import { failedWords, offerWords, type Failed } from '@/lib/tip-invites/words';
import { PubButton, PubNote, pubButton } from './pub-parts';
import { PubQuiet } from './pub-quiet';
import {
  CopySaid,
  goToTipMe,
  InviteHeart,
  InviteLoading,
  InvitesClosed,
  QuietHeart,
  ShareButton,
  useInviteMessage,
} from './tip-invite-parts';

const SIGN_UP = '/sign-up?for=tips';
const wonder = <QuietHeart mood="wonder" />;
const makeMyPage = (
  <Link className={pubButton('go')} href={SIGN_UP}>
    Make my page
  </Link>
);
const dashboard = (
  <Link className={pubButton('go')} href="/dashboard">
    Go to my dashboard
  </Link>
);

type Seen =
  | OpenedTipInvite
  | { state: 'loading' | 'reported' | 'closed' }
  | { state: 'failed'; why: Failed };
type Offer = Extract<OpenedTipInvite, { amountMinor: string }>;

/** The supporter opened their own link. */
function Mine({ invite }: { invite: MyTipInvite }) {
  const { copied, trouble, share } = useInviteMessage(invite);
  return (
    <PubQuiet
      title="This is the invite you made"
      after={<CopySaid copied={copied} trouble={trouble} />}
      actions={
        <>
          <ShareButton onShare={share} />
          <Link className={pubButton()} href={`/invite?cancel=${invite.id}`}>
            Cancel this invite
          </Link>
        </>
      }
    >
      Send it to {shortInviteName(invite.recipientName)}. They’ll see that you’d
      like to tip them <Money minor={invite.amountMinor} />.
    </PubQuiet>
  );
}

/** Who wants to tip them, how much, and that nothing is paid yet. */
function OfferPage({
  offer,
  busy,
  failed,
  onJoin,
  onReport,
}: {
  offer: Offer;
  busy: 'make' | 'have' | 'report' | null;
  failed: string;
  onJoin: (how: 'make' | 'have') => void;
  onReport: () => void;
}) {
  const { supporterName: name, amountMinor, handle, pageLive } = offer;
  const says = offerWords(name);
  const has = handle !== null;
  return (
    <div className="pub-two pub-two--mid">
      <div>
        <InviteHeart />
        <h1 className="pub-inv-offer" tabIndex={-1}>
          {name} wants to tip you <Money minor={amountMinor} />
        </h1>
        <p className="pub-big__more">
          {!has
            ? 'You need a TipMe page to get it. It’s free to make.'
            : pageLive
              ? 'You already have a page, so they can tip you there.'
              : 'You already have a page. They can tip you there once it’s open.'}
        </p>
      </div>
      <section className="pub-card">
        <h2>{has ? 'Use this invite?' : 'How it works'}</h2>
        {has ? (
          <p className="pub-lede">
            {pageLive
              ? `We’ll tell ${name} that your page is @${handle}.`
              : `We’ll tell ${name} when your page, @${handle}, is open.`}
          </p>
        ) : (
          <>
            <ol className="pub-inv-how">
              <li>
                <span>You make your page. You need an email address.</span>
              </li>
              <li>
                <span>{says.we}</span>
              </li>
              <li>
                <span>{says.pays}</span>
              </li>
            </ol>
            <p className="pub-hint">
              Nothing has been paid yet. {says.decides}
            </p>
          </>
        )}
        {failed && <PubNote tone="bad">{failed}</PubNote>}
        <div className="pub-acts">
          {has ? (
            <PubButton
              kind="go"
              busy={busy === 'have'}
              disabled={busy !== null}
              onClick={() => onJoin('have')}
            >
              {pageLive ? says.tell : 'Yes, use it'}
            </PubButton>
          ) : (
            <>
              <PubButton
                kind="go"
                busy={busy === 'make'}
                disabled={busy !== null}
                onClick={() => onJoin('make')}
              >
                Make my page
              </PubButton>
              {/* Signed in without a page, signing in again leads nowhere. */}
              {!offer.signedIn && (
                <PubButton
                  busy={busy === 'have'}
                  disabled={busy !== null}
                  onClick={() => onJoin('have')}
                >
                  I already have one
                </PubButton>
              )}
            </>
          )}
        </div>
        <p className="pub-inv-way">
          <button
            type="button"
            className="pub-link"
            disabled={busy !== null}
            onClick={onReport}
          >
            I don’t know this person
          </button>
        </p>
      </section>
    </div>
  );
}

/**
 * `/i/<code>`: what someone invited to get a tip sees (approved on the review board, 28 Dec 2026), behind
 * the tip_invites switch. The code goes to the API in the body of a call. "Make my page" and "I already
 * have one" keep the invite in this browser for a day (the API's own cookie), so it comes along through
 * the emailed code; nothing is taken, held or promised here.
 */
export function TipInviteOpen({ code }: { code: string }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState<Seen>({
    state: isTipInviteCode(code) ? 'loading' : 'lost',
  });
  const [busy, setBusy] = useState<'make' | 'have' | 'report' | 'read' | null>(
    null,
  );
  const [failed, setFailed] = useState('');

  const take = useCallback(
    (result: Awaited<ReturnType<typeof openInvite>>) => {
      setBusy(null);
      setFailed('');
      if (!result.ok)
        setSeen(
          result.status === 404
            ? { state: 'closed' }
            : { state: 'failed', why: result },
        );
      // Their own, but used, over or cancelled: their invites say what became of it.
      else if (result.data.state === 'self' && !result.data.invite)
        router.replace('/invite');
      else setSeen(result.data);
    },
    [router],
  );
  const load = async () => take(await openInvite(code));
  useEffect(() => {
    // Also when the browser brings the page back: they may have signed in, or used it, since.
    if (!isTipInviteCode(code)) return;
    let here = true;
    void openInvite(code).then((result) => {
      if (here) take(result);
    });
    return () => {
      here = false;
    };
  }, [code, take]);

  // A new screen after an answer takes the reader to its heading; the first one doesn't.
  const last = useRef<Seen['state']>('loading');
  useEffect(() => {
    const before = last.current;
    last.current = seen.state;
    if (before !== seen.state && before !== 'loading')
      box.current?.querySelector<HTMLElement>('h1')?.focus();
  }, [seen.state]);

  const join = async (how: 'make' | 'have') => {
    setBusy(how);
    setFailed('');
    const result = await joinInvite(code);
    if (result.ok) {
      if (result.data.state === 'sign_up' || how === 'make')
        return router.push(how === 'make' ? SIGN_UP : '/sign-in');
      return load();
    }
    setBusy(null);
    // Used, over, cancelled, or no longer theirs to use: the invite's own page says which.
    if ([403, 404, 409].includes(result.status)) await load();
    else setFailed(failedWords(result));
  };
  const report = async () => {
    setBusy('report');
    setFailed('');
    const result = await reportInvite(code);
    setBusy(null);
    if (result.ok) setSeen({ state: 'reported' });
    else setFailed(failedWords(result));
  };

  const body = () => {
    switch (seen.state) {
      case 'loading':
        return <InviteLoading label="Loading your invite" />;
      case 'closed':
        return <InvitesClosed />;
      case 'failed':
        return (
          <PubQuiet
            title="We couldn’t load this invite"
            actions={
              <PubButton
                kind="go"
                busy={busy === 'read'}
                onClick={() => {
                  setBusy('read');
                  void load();
                }}
              >
                Try again
              </PubButton>
            }
          >
            {seen.why.status === 0
              ? 'Check your connection, then try again.'
              : failedWords(seen.why)}
          </PubQuiet>
        );
      case 'self':
        return seen.invite && <Mine invite={seen.invite} />;
      case 'open':
      case 'mine':
        return (
          <OfferPage
            offer={seen}
            busy={busy === 'read' ? null : busy}
            failed={failed}
            onJoin={(how) => void join(how)}
            onReport={() => void report()}
          />
        );
      case 'joined':
        return (
          <PubQuiet
            heart={<QuietHeart mood="glad" />}
            title="Open your page next"
            actions={seen.handle ? dashboard : makeMyPage}
          >
            You’ve used this invite. We’ll tell {seen.supporterName} when your
            page is open. Nothing has been paid yet.
          </PubQuiet>
        );
      case 'told':
        return (
          <PubQuiet
            heart={<QuietHeart mood="glad" />}
            title={`We’ve told ${seen.supporterName}`}
            actions={dashboard}
          >
            They know your page is ready. If they tip you, you’ll see it on
            Home.
          </PubQuiet>
        );
      case 'ended':
        return (
          <PubQuiet
            heart={wonder}
            title="This invite has ended"
            actions={makeMyPage}
          >
            Invites last {seen.days} days. Ask {seen.supporterName} for a new
            one, or make your page anyway and send them your link.
          </PubQuiet>
        );
      case 'used':
        return (
          <PubQuiet
            heart={wonder}
            title="This invite has been used"
            actions={
              <Link className={pubButton('go')} href="/sign-in">
                Sign in
              </Link>
            }
          >
            Someone has already joined with it. If that was you, sign in to see
            your page.
          </PubQuiet>
        );
      case 'off':
        return (
          <PubQuiet
            heart={wonder}
            title="This invite was cancelled"
            actions={makeMyPage}
          >
            You can still make a page, and share it with anyone.
          </PubQuiet>
        );
      case 'paused':
        return (
          <PubQuiet
            title="You can’t use this invite right now"
            actions={dashboard}
          >
            Your page is paused by TipMe, so nobody can tip you there.
          </PubQuiet>
        );
      case 'reported':
        return (
          <PubQuiet title="Thank you for telling us" actions={goToTipMe}>
            We’ve closed this invite, and TipMe will look at it.
          </PubQuiet>
        );
      case 'lost':
        return (
          <PubQuiet
            heart={wonder}
            title="We can’t find this invite"
            actions={goToTipMe}
          >
            The link may be incomplete. Ask the person who sent it to send it
            again.
          </PubQuiet>
        );
    }
  };
  return (
    <div ref={box} className="pub-inv" data-invite={seen.state}>
      {body()}
    </div>
  );
}
