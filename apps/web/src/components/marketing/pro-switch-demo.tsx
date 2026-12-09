'use client';
import { useState } from 'react';
import { ProBadge } from '@tipme/ui';

/**
 * Free or Pro, side by side on one sample page (the /pro page, 10 Dec 2026). Flip the switch and
 * the page shows only what the Pro list says it adds: the Pro badge, a cover that loops, up to 8
 * links with one featured (3 on Free), and the person's own tip amounts in place of the standard
 * ones. An example page: Zainab is one of TipMe's own example people (a reserved handle).
 */
const LINKS = ['IG', 'X', 'TT', 'YT', 'Web', 'TG', 'in', 'SC'] as const;

export function ProSwitchDemo({
  standard,
  own,
}: {
  /** The standard amounts, formatted (STANDARD_TIP_PRESETS_MINOR). */
  standard: readonly string[];
  /** Zainab's own amounts on Pro, written short so ₦1,000,000 fits (owner, 3 Nov 2026). */
  own: readonly string[];
}) {
  const [pro, setPro] = useState(true);
  const amounts = pro ? own : standard;
  const links = pro ? LINKS.length : 3;

  return (
    <div className="pswitch" data-pro={pro || undefined}>
      <div className="pswitch__control">
        <span className="pswitch__side" data-on={!pro || undefined}>
          Free
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={pro}
          aria-label="Show the page on Pro"
          className="pswitch__toggle"
          onClick={() => setPro(!pro)}
        >
          <span className="pswitch__knob" />
        </button>
        <span className="pswitch__side" data-on={pro || undefined}>
          Pro
        </span>
      </div>

      <div
        className="pswitch__page"
        role="group"
        aria-label={`Example page on ${pro ? 'Pro' : 'Free'}`}
      >
        <div className="pswitch__cover" aria-hidden="true">
          <div className="pswitch__bars">
            {Array.from({ length: 18 }, (_, i) => (
              <span key={i} style={{ height: `${30 + ((i * 37) % 55)}%` }} />
            ))}
          </div>
          <span className="pswitch__loop">
            {pro ? 'Slow loop' : 'Plays once'}
          </span>
        </div>
        <div className="pswitch__body">
          <span className="pswitch__avatar" aria-hidden="true">
            Z
          </span>
          <div className="pswitch__name">
            <strong>Zainab</strong>
            <span className="pswitch__badge" aria-hidden={!pro}>
              <ProBadge />
            </span>
          </div>
          <p className="pswitch__handle">Streamer · usetipme.xyz/@zainab</p>

          <ul className="pswitch__links" aria-label={`${links} links`}>
            {LINKS.map((link, i) => (
              <li
                key={link}
                data-shown={i < links || undefined}
                data-featured={(pro && i === 0) || undefined}
                aria-hidden={i >= links || undefined}
              >
                {link}
              </li>
            ))}
          </ul>

          <div className="pswitch__amounts" aria-label="Tip amounts">
            {amounts.map((amount, i) => (
              <span
                key={`${pro}-${amount}`}
                className="pswitch__amount money"
                data-chosen={i === 1 || undefined}
                style={{ animationDelay: `${i * 60}ms` }}
              >
                {amount}
              </span>
            ))}
          </div>
        </div>
      </div>

      <ul className="pswitch__notes" aria-live="polite">
        {pro ? (
          <>
            <li>The Pro badge beside the name</li>
            <li>Every animated cover, on a slow loop</li>
            <li>Up to 8 links, one featured</li>
            <li>Your own tip amounts</li>
          </>
        ) : (
          <>
            <li>Your page, photo and cover</li>
            <li>Three animated covers that play once</li>
            <li>Up to 3 social links</li>
            <li>The standard tip amounts</li>
          </>
        )}
      </ul>
    </div>
  );
}
