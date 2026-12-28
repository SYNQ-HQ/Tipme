'use client';
import { useSearchParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import type { MyTipInvite, MyTipInvites } from '@tipme/contracts';
import { shortInviteName } from '@tipme/contracts/tip-invite';
import type { SessionResult } from '@/lib/session-client';
import { cancelInvite, readMyInvites } from '@/lib/tip-invites/api';
import { failedWords } from '@/lib/tip-invites/words';
import { PubButton, PubNote, pubButton } from './pub-parts';
import { PubQuiet } from './pub-quiet';
import { TipInviteForm } from './tip-invite-form';
import { TipInviteLink } from './tip-invite-link';
import { TipInviteList } from './tip-invite-list';
import {
  goToTipMe,
  InviteLoading,
  InvitesClosed,
  QuietHeart,
} from './tip-invite-parts';

type Screen = '' | 'new=1' | `send=${string}` | `cancel=${string}`;

/**
 * Another of this page's screens, at its own address. The address changes without asking the server, so
 * what was read stays, and Back works.
 */
function Step({
  to,
  children,
  ...props
}: {
  to: Screen;
  className: string;
  'aria-label'?: string;
  children: ReactNode;
}) {
  const href = to ? `/invite?${to}` : '/invite';
  const go = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    show(to);
  };
  return (
    <a {...props} href={href} onClick={go}>
      {children}
    </a>
  );
}
function show(to: Screen) {
  window.history.pushState(null, '', to ? `/invite?${to}` : '/invite');
  window.scrollTo(0, 0);
}

function CancelInvite({
  invite,
  onCancelled,
}: {
  invite: MyTipInvite;
  onCancelled: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const cancel = async () => {
    setBusy(true);
    setFailed('');
    const result = await cancelInvite(invite.id);
    setBusy(false);
    // Already used, over or gone: the list says what is true now.
    if (result.ok || result.status === 404 || result.status === 409)
      onCancelled();
    else setFailed(failedWords(result));
  };
  return (
    <PubQuiet
      title={`Cancel ${shortInviteName(invite.recipientName)}’s invite?`}
      after={failed && <PubNote tone="bad">{failed}</PubNote>}
      actions={
        <>
          <PubButton kind="go" busy={busy} onClick={() => void cancel()}>
            {busy ? 'Cancelling' : 'Cancel the invite'}
          </PubButton>
          <Step to="" className={pubButton()}>
            Keep it
          </Step>
        </>
      }
    >
      The link will stop working. If they’ve already made a page, they keep it.
    </PubQuiet>
  );
}

/**
 * `/invite`: making an invite, its link to send, and one's own invites (approved on the review board, 28
 * Dec 2026), behind the tip_invites switch. The server says whose they are: the account's, or this
 * browser's. No money is taken or held here.
 */
export function TipInviteDesk() {
  const search = useSearchParams();
  const box = useRef<HTMLDivElement>(null);
  const [read, setRead] = useState<SessionResult<MyTipInvites> | null>(null);
  const [asking, setAsking] = useState(false);
  /** Just made, so its link page is the drawn one, without the way to cancel. */
  const [made, setMade] = useState('');
  const [emptied, setEmptied] = useState(false);
  const [closed, setClosed] = useState(false);

  const take = useCallback((result: SessionResult<MyTipInvites>) => {
    if (!result.ok && result.status === 404) setClosed(true);
    // A read that fails later leaves what was read before.
    setRead((now) => (result.ok || !now?.ok ? result : now));
  }, []);
  const load = async () => take(await readMyInvites());
  useEffect(() => {
    // Also when the browser brings the page back: a waiting one may be ready.
    let here = true;
    void readMyInvites().then((result) => {
      if (here) take(result);
    });
    return () => {
      here = false;
    };
  }, [take]);

  const mine = read?.ok ? read.data : null;
  const change = (invites: (now: MyTipInvite[]) => MyTipInvite[]) =>
    setRead((now) =>
      now?.ok
        ? { ...now, data: { ...now.data, invites: invites(now.data.invites) } }
        : now,
    );
  const waiting = mine?.invites.filter((i) => i.status === 'waiting') ?? [];
  const sending = waiting.find((i) => i.id === search.get('send'));
  const cancelling = waiting.find((i) => i.id === search.get('cancel'));
  const screen = closed
    ? 'closed'
    : !mine
      ? read
        ? 'failed'
        : 'loading'
      : !mine.allowed
        ? 'paused'
        : cancelling
          ? 'cancel'
          : sending
            ? 'send'
            : search.get('new') === '1' ||
                (mine.invites.length === 0 && !emptied)
              ? waiting.length >= mine.rules.maxWaiting
                ? 'full'
                : 'form'
              : mine.invites.length === 0
                ? 'none'
                : 'list';

  // Moving between screens takes the reader to the new one's heading; the first one doesn't.
  const last = useRef('loading');
  useEffect(() => {
    const before = last.current;
    last.current = screen;
    if (before !== screen && before !== 'loading' && before !== 'failed')
      box.current?.querySelector<HTMLElement>('h1')?.focus();
  }, [screen]);

  const body = () => {
    if (screen === 'loading') return <InviteLoading label="Loading invites" />;
    if (screen === 'closed') return <InvitesClosed />;
    if (!mine)
      return (
        <div className="pub-inv-list">
          <section className="pub-card">
            <h1 tabIndex={-1}>Your invites</h1>
            <PubNote tone="bad" title="We couldn’t load your invites">
              {read && !read.ok && read.status !== 0
                ? failedWords(read)
                : 'Check your connection, then try again.'}
            </PubNote>
            <div className="pub-acts">
              <PubButton
                kind="go"
                busy={asking}
                onClick={() => {
                  setAsking(true);
                  void load().finally(() => setAsking(false));
                }}
              >
                Try again
              </PubButton>
            </div>
          </section>
        </div>
      );
    if (screen === 'paused')
      return (
        <PubQuiet title="You can’t send invites right now" actions={goToTipMe}>
          Your page is paused by TipMe, so it can’t make invites.
        </PubQuiet>
      );
    if (screen === 'full')
      return (
        <PubQuiet
          heart={<QuietHeart mood="wonder" />}
          title={`You have ${waiting.length} invites waiting`}
          actions={
            <Step to="" className={pubButton('go')}>
              See my invites
            </Step>
          }
        >
          That’s the most at one time. An invite ends when the person joins, or
          after {mine.rules.days} days.
        </PubQuiet>
      );
    if (screen === 'form')
      return (
        <TipInviteForm
          mine={mine}
          onMade={(invite) => {
            change((now) => [
              ...now.filter((i) => i.status === 'ready'),
              invite,
              ...now.filter((i) => i.status === 'waiting'),
            ]);
            setMade(invite.id);
            show(`send=${invite.id}`);
          }}
          onRefused={(code) => {
            // Counted again below: this address is the form's, or the "ten are waiting" page.
            if (code === 'TIP_INVITES_FULL' && search.get('new') !== '1')
              show('new=1');
            void load();
          }}
        />
      );
    if (cancelling)
      return (
        <CancelInvite
          key={cancelling.id}
          invite={cancelling}
          onCancelled={() => {
            change((now) => now.filter((i) => i.id !== cancelling.id));
            setEmptied(true);
            show('');
            void load();
          }}
        />
      );
    if (sending)
      return (
        <TipInviteLink
          key={sending.id}
          invite={sending}
          hasPage={mine.maker.kind === 'page'}
          onLeft={() =>
            change((now) =>
              now.map((i) =>
                i.id === sending.id ? { ...i, willEmail: true } : i,
              ),
            )
          }
          onGone={() => {
            show('');
            void load();
          }}
        >
          <Step to="new=1" className="pub-link">
            Invite someone else
          </Step>
          {sending.id !== made && (
            <Step to={`cancel=${sending.id}`} className="pub-link">
              Cancel this invite
            </Step>
          )}
        </TipInviteLink>
      );
    if (screen === 'none')
      return (
        <PubQuiet
          heart={<QuietHeart mood="glad" />}
          title="No invites waiting"
          actions={
            <Step to="new=1" className={pubButton('go')}>
              Invite someone to get a tip
            </Step>
          }
        >
          Know someone who should be on TipMe?
        </PubQuiet>
      );
    return (
      <TipInviteList
        invites={mine.invites}
        shareLink={(invite, label) => (
          <Step
            to={`send=${invite.id}`}
            className={pubButton()}
            aria-label={label}
          >
            Share
          </Step>
        )}
      >
        <Step to="new=1" className={pubButton()}>
          Invite someone else
        </Step>
      </TipInviteList>
    );
  };
  return (
    <div ref={box} className="pub-inv" data-invites={screen}>
      {body()}
    </div>
  );
}
