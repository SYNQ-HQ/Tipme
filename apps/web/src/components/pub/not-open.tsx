'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import { squeezeWords } from '@/lib/squeeze-words';
import { NOT_OPEN_NOTE, typedUsername } from '@/lib/not-open';
import { PrefixField } from './prefix-field';
import { PubButton } from './pub-parts';

/**
 * A person's page that isn't open (approved on the review board, 24 and 25 Dec 2026), behind the
 * dashboard_redesign switch. The same for an unknown, private, deleted or paused page, so it never
 * says which, and never repeats the name in the link. "Let them know" only opens the phone's own
 * share list: TipMe sends nothing and tells nobody.
 */
export function NotOpen() {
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
