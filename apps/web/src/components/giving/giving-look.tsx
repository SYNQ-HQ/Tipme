import { preload } from 'react-dom';
import type { givingLook } from '@/lib/giving/giving-look-css';

/**
 * The organisation's look (spec §6.1 "Look", §9a), as a styled tip page writes it
 * (studio-styles/style-page.tsx): the header's neutrals and the style's fonts in a `<style>`, and
 * one preload for the face that sets the name. The tokens themselves sit on the page root.
 */
export function GivingLook({
  look,
}: {
  look: Pick<ReturnType<typeof givingLook>, 'css' | 'fontPreload'>;
}) {
  if (look.fontPreload)
    preload(look.fontPreload, {
      as: 'font',
      type: 'font/woff2',
      crossOrigin: 'anonymous',
    });
  return <style>{look.css}</style>;
}
