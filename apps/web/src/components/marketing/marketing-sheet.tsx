'use client';
import dynamic from 'next/dynamic';

/**
 * The marketing pages' stylesheets (app/marketing-v2.css plus the page's own), loaded only where
 * that page renders. A page that imported its sheets linked them with its route, and every
 * prefetch of a link to it (the logo, the header, the calls to action, from every page) preloaded
 * them where nothing used them: Chrome's "preloaded but not used" warning (CI, 10 Dec 2026). Behind
 * next/dynamic a sheet is linked, render-blocking, only in the HTML of the page that renders it,
 * and no prefetch preloads it, as with the Studio styles (studio-styles/style-sheets.tsx).
 * route-css.test.mjs holds every page to its sheet and no other file to these stylesheets.
 */
const SHEETS = {
  home: dynamic(() => import('./sheets/home')),
  pro: dynamic(() => import('./sheets/pro')),
  'for-creators': dynamic(() => import('./sheets/for-creators')),
  'for-businesses': dynamic(() => import('./sheets/for-businesses')),
  'sign-in': dynamic(() => import('./sheets/sign-in')),
  'sign-up': dynamic(() => import('./sheets/sign-up')),
};

export type MarketingSheetName = keyof typeof SHEETS;

export function MarketingSheet({ page }: { page: MarketingSheetName }) {
  const Sheet = SHEETS[page];
  return <Sheet />;
}
