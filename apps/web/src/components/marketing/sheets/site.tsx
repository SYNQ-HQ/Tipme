'use client';
import '../../landing/styles/base.css';
import '../../landing/styles/shared.css';
import '../../landing/styles/sections.css';
// Nothing here uses it, but with the same four in the same order the build shares Home's one file;
// without it Home's rules are split in two and Home downloads more (test/route-css.test.mjs).
import '../../landing/styles/interactive.css';
import '../../site/site.css';

/** Renders nothing: Home's own sheets, then what its other pages add (see marketing-sheet.tsx). */
export default function SiteSheet() {
  return null;
}
