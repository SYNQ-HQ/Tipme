'use client';
import { usePathname } from 'next/navigation';
import { Suspense } from 'react';
import { preload } from 'react-dom';

/**
 * The header logo's two masks (globals.css .wordmark), asked for with the HTML rather than once the
 * CSS is read, so the logo does not paint blank first. CSS masks load in CORS mode; the preload
 * matches it, so each is one request. Not on Home: its own nav carries the logo in its sheet
 * (components/landing/styles/sections.css) and the shared header is hidden there.
 */
export function LogoPreload() {
  return (
    <Suspense fallback={null}>
      <Preload />
    </Suspense>
  );
}

function Preload() {
  const path = usePathname();
  // Not on Home, and not in the tip button's frame (public API step 7), which has no header.
  if (path !== '/' && !path.startsWith('/embed/'))
    for (const part of ['ink', 'accent'])
      preload(`/brand/tipme-wordmark-${part}.png`, {
        as: 'image',
        crossOrigin: 'anonymous',
      });
  return null;
}
