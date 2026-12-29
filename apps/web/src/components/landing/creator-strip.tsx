import Link from 'next/link';
import { CREATORS, isPlaceholder, type Creator } from '@/lib/landing/creators';

export function CreatorCard({ c, dup }: { c: Creator; dup: boolean }) {
  const placeholder = isPlaceholder(c);
  const handle = c.handle.replace(/^@/, '');
  const inner = (
    <>
      {c.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={c.photo}
          alt={c.name || 'TipMe creator'}
          loading="lazy"
          decoding="async"
        />
      ) : (
        <div className="ph">
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="22" r="12" fill="currentColor" />
            <path d="M8 60c2-14 12-22 24-22s22 8 24 22z" fill="currentColor" />
          </svg>
          <small>Photo</small>
        </div>
      )}
      <span className="tipbtn">
        <svg width="13" height="12" viewBox="0 0 32 30" aria-hidden="true">
          <path
            fill="#7A32F9"
            d="M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z"
          />
        </svg>
        Tip
      </span>
      <div className="cap">
        <span className="role">
          {c.role}
          {c.city ? ` · ${c.city}` : ''}
        </span>
        <b>{c.name || 'Creator name'}</b>
        <span className="hd">@{handle || 'handle'}</span>
      </div>
    </>
  );
  const hidden = dup
    ? ({ 'aria-hidden': true, tabIndex: -1 } as const)
    : undefined;
  const cls = `person${placeholder ? ' empty' : ''}${dup ? ' dup' : ''}`;
  return placeholder ? (
    <div className={cls} aria-hidden={hidden ? true : undefined}>
      {inner}
    </div>
  ) : (
    <Link className={cls} href={`/@${encodeURIComponent(handle)}`} {...hidden}>
      {inner}
    </Link>
  );
}

/**
 * "Real people. Real tips." A slow belt of creator cards (a swipe row on phones). Cards with a
 * missing name, handle or photo are placeholders, labelled as such, until real creators (with
 * their permission) are added in lib/landing/creators.ts; until then the home page leaves the strip
 * out. The second copy of the row is for the seamless loop: hidden from screen readers and the tab
 * order.
 */
export function CreatorStrip() {
  const allReal = CREATORS.every((c) => !isPlaceholder(c));
  return (
    <div className="wrap">
      <section
        className="sec people"
        id="people"
        data-scene="base"
        aria-labelledby="peopleH"
      >
        <div className="peoplehead">
          <h2 className="h2 rl" id="peopleH">
            Real people. Real tips.
          </h2>
          <p className="small rr">
            Barbers, DJs, streamers and waiters getting thanked by the people
            they serve. Tap anyone to visit their tip page.
          </p>
        </div>
        <div className="belt">
          <div className="row" id="peopleRow">
            {CREATORS.map((c, i) => (
              <CreatorCard key={`a${i}`} c={c} dup={false} />
            ))}
            {CREATORS.map((c, i) => (
              <CreatorCard key={`b${i}`} c={c} dup />
            ))}
          </div>
        </div>
        {!allReal && (
          <div className="peoplecap" id="peopleCap">
            Placeholder photos and names, until real TipMe creators are added.
          </div>
        )}
      </section>
    </div>
  );
}
