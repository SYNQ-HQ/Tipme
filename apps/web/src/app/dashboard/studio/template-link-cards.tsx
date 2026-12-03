'use client';
import Link from 'next/link';
import { CardBody, templateArt } from './template-cards';
import { templateCards, templateHref } from './template-model';
import './cards.css';

/**
 * Setup's "What best describes you?" (templates design §10.2; review ruling T9-I1): the six
 * template cards as a list of links into Page Studio (`/dashboard/studio?template=<id>`). Choosing
 * one leaves the page, so each is a link, never a radio: nothing is checked, Tab moves card to
 * card and Enter follows the link. Same drawing as the Studio cards. A link's name is its title
 * and line; the drawing is hidden from it.
 */
export function TemplateLinkCards({
  plan,
  name,
  labelledBy,
}: {
  plan: 'free' | 'pro';
  name: string;
  labelledBy: string;
}) {
  return (
    <ul
      aria-labelledby={labelledBy}
      className="pst-tcards pst-tcards--links"
      // A strip that scrolls sideways on a phone by design (the design probes skip its inside).
      data-strip=""
    >
      {templateCards().map((t) => (
        <li key={t.id} className="pst-tcard">
          <Link href={templateHref(t.id)} className="pst-tcard__link">
            <CardBody
              art={templateArt(t, name)}
              pro={plan !== 'pro'}
              title={t.name}
              description={t.description}
              artHidden
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
