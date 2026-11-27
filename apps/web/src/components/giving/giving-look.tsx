import type { PublicGivingPage } from '@tipme/contracts';
import { givingLookCss } from '@/lib/giving/giving-look-css';

/**
 * The organisation's look (spec §6.1 "Look", §9a): Classic on Free, a curated Page Studio style on
 * Pro, as the API resolved it. The tokens sit on `.giving-public[data-look]`, which giving.css maps
 * onto the site's own tokens, so every shared key and field takes the look with no variant of its
 * own.
 */
export function GivingLook({
  look,
}: {
  look: PublicGivingPage['organisation']['look'];
}) {
  return <style>{givingLookCss(look)}</style>;
}
