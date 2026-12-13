'use client';
import Link from 'next/link';
import { useDarkReadyPage } from '@/app/dashboard/dark-ready';
import { Chip } from '../chip';
import { PosterSticker } from '../poster-sticker';

/**
 * The dashboard's 404 (reference SCREENS.lost 1821–1823) on the base scene: "404", "We can’t find
 * that page.", a giant "Lost." and a reassurance. Drawn inside the dashboard by
 * app/dashboard/not-found.tsx, so the frame, the tab bar and the theme are around it. A page built
 * for dark by definition, though its path is unknown: it tells the frame (useDarkReadyPage).
 */
export function PosterLost() {
  useDarkReadyPage();
  return (
    <div className="dp dpl">
      <section className="dpl-hd" aria-labelledby="dpl-hi">
        <PosterSticker
          kind="heart"
          style={
            { top: '8%', right: '8%', '--sr': '-16deg' } as React.CSSProperties
          }
        />
        <div className="dp-rl">
          <Chip>404</Chip>
        </div>
        <h1 id="dpl-hi" className="dp-hi dp-rl" tabIndex={-1}>
          We can’t find that page.
        </h1>
        <div className="dpl-word dp-rl" aria-hidden="true">
          Lost.
        </div>
        <p className="dp-say dp-rl">
          The link may be old. Your money and your tips are{' '}
          <em>right where you left them</em>.
        </p>
        <div className="dpl-acts dp-rl">
          <Link className="dpl-go" href="/dashboard">
            Go home
          </Link>
          <Link className="dpl-tips" href="/dashboard/tips">
            My tips
          </Link>
        </div>
      </section>
    </div>
  );
}
