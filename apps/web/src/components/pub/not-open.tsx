'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { squeezeWords } from '@/lib/squeeze-words';
import { NOT_OPEN_NOTE, typedUsername } from '@/lib/not-open';
import { apiFetch } from '@/lib/session-client';
import { PrefixField } from './prefix-field';
import { PubButton, PubSkeleton, pubButton } from './pub-parts';
import { PubQuiet } from './pub-quiet';

/** What the quiet page below is drawn with, only where it may show. */
const Sheet = dynamic(() => import('./pub-lilac-sheet'));

/** A page that isn't open is drawn after this long, whether or not the name could be checked. */
const CHECK_MS = 2500;

/** An address nobody has (the review board, 28 Dec 2026): offered while tip_invites is on. */
function NobodyThere({ handle }: { handle: string }) {
  return (
    <PubQuiet
      heart={
        <div className="pub-one__heart">
          <HeartButton mood="wonder" />
        </div>
      }
      title={`No one is at @${handle} yet`}
      actions={
        <>
          <Link className={pubButton('go')} href="/invite?new=1">
            Invite someone to get a tip
          </Link>
          <Link
            className={pubButton()}
            href={`/sign-up?handle=${encodeURIComponent(handle)}`}
          >
            Get this username
          </Link>
        </>
      }
    >
      Check the spelling. If you wanted to tip someone who isn’t on TipMe, you
      can invite them.
    </PubQuiet>
  );
}

/**
 * With tip_invites on, an address nobody has says so and offers an invite. Only when the public
 * availability check, the one sign-up uses, says the name is free: a private, paused, held or deleted
 * page, and a check that fails, keep the page below, which never says which it is.
 */
export function NotOpen({ invites = false }: { invites?: boolean }) {
  const handle = typedUsername(usePathname());
  // From a printed code there was a page once: never "no one". Read once: analytics tidies the address.
  const search = useSearchParams();
  const [scanned] = useState(() => search.get('src') === 'qr');
  const ask = invites && !scanned && handle !== null;
  const [free, setFree] = useState<boolean | null>(null);
  useEffect(() => {
    if (!ask) return;
    let here = true;
    void apiFetch<{ status: string }>(
      `/v1/handles/${encodeURIComponent(handle)}/availability`,
      { timeoutMs: CHECK_MS },
    ).then((result) => {
      if (here) setFree(result.ok && result.data.status === 'available');
    });
    return () => {
      here = false;
    };
  }, [ask, handle]);
  if (!ask || free === false) return <ClosedPage />;
  if (free === null)
    return (
      <div className="pub-one">
        <Sheet />
        <section className="pub-card">
          <PubSkeleton label="Looking for this page" />
        </section>
      </div>
    );
  return (
    <>
      <Sheet />
      <NobodyThere handle={handle} />
    </>
  );
}

/**
 * A person's page that isn't open (approved on the review board, 24 and 25 Dec 2026), behind the
 * public_redesign switch. The same for an unknown, private, deleted or paused page, so it never
 * says which, and never repeats the name in the link. "Let them know" only opens the phone's own
 * share list: TipMe sends nothing and tells nobody.
 */
function ClosedPage() {
  const router = useRouter();
  // From a printed code there is no name to mistype. Read once: analytics tidies the address.
  const search = useSearchParams();
  const [scanned] = useState(() => search.get('src') === 'qr');
  const [count, setCount] = useState(0);
  const [name, setName] = useState('');
  const [bad, setBad] = useState(false);
  const [told, setTold] = useState('');
  const open = (event: FormEvent) => {
    event.preventDefault();
    const username = typedUsername(name);
    if (username) router.push(`/@${username}`);
    else setBad(true);
  };
  const tell = async () => {
    try {
      if (navigator.share) await navigator.share({ text: NOT_OPEN_NOTE });
      else {
        await navigator.clipboard.writeText(NOT_OPEN_NOTE);
        setTold('Note copied. Paste it in a message to them.');
      }
    } catch {
      // They closed the share list.
    }
  };
  return (
    <div className="pub-closed">
      <HeartButton mood="wonder" onSqueeze={setCount} />
      <p className="pub-closed__count" role="status">
        {squeezeWords(count)}
      </p>
      <h1>This page isn’t open right now</h1>
      <p>
        {scanned
          ? 'The person may have paused it.'
          : 'The person may have paused it, or the name in the link may be mistyped.'}{' '}
        Opening it doesn’t charge you anything.
      </p>
      <section className="pub-card">
        {!scanned && (
          <form className="pub-closed__name" onSubmit={open} noValidate>
            <PrefixField
              id="closed-name"
              label="Check the name"
              prefix="@"
              maxLength={200}
              value={name}
              error={bad ? 'Enter their username, like adaeze.' : undefined}
              onChange={(event) => {
                setName(event.target.value);
                setBad(false);
              }}
            />
            <PubButton kind="go" type="submit">
              Open
            </PubButton>
          </form>
        )}
        <div className="pub-closed__tell">
          <p>
            <b>Still want to thank them?</b>
            <small>Send them a note that their page isn’t opening.</small>
          </p>
          <PubButton
            kind={scanned ? 'go' : 'plain'}
            onClick={() => void tell()}
          >
            Let them know
          </PubButton>
        </div>
        <p className="pub-hint" role="status">
          {told}
        </p>
      </section>
    </div>
  );
}

/** Under the page: the ways on. */
export function NotOpenFoot({ showDemo }: { showDemo: boolean }) {
  return (
    <>
      <Link href="/">Go to TipMe</Link>
      <Link href="/sign-up">Get your own page</Link>
      {showDemo && <Link href="/@ada">See a demo page</Link>}
    </>
  );
}
