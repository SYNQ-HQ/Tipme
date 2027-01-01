'use client';
import dynamic from 'next/dynamic';

/**
 * The home page's stylesheets (the landing, components/landing/styles), loaded only where Home
 * renders. Imported by the page they would be linked with its route, and every prefetch of a link
 * to Home (the logo, from every page) would preload them where nothing uses them. Behind
 * next/dynamic the sheet is linked, render-blocking, only in Home's own HTML, and no prefetch
 * preloads it, as with the Studio styles (studio-styles/style-sheets.tsx).
 */
const SHEETS = {
  home: dynamic(() => import('./sheets/home')),
  // Pro, For creators, For businesses, Careers, Privacy and Terms in Home's look (components/site).
  site: dynamic(() => import('./sheets/site')),
  // Home's strip of real people, only while it shows (landing-page.tsx).
  people: dynamic(() => import('./sheets/people')),
};

export type MarketingSheetName = keyof typeof SHEETS;

export function MarketingSheet({ page }: { page: MarketingSheetName }) {
  const Sheet = SHEETS[page];
  return <Sheet />;
}
