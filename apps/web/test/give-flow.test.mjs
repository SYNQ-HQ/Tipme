import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  amountProblem,
  emptyDraft,
  firstStep,
  summaryLines,
} from '../src/lib/giving/give-flow.ts';
import { givingTag } from '../src/lib/giving/giving-tag.ts';
import {
  givingImageSource,
  givingLook,
} from '../src/lib/giving/giving-look-css.ts';

// TipMe Giving, Task 9 (spec §6.1): the giver's steps, from the page the API resolved.

const OFFERING = { slug: 'offering', name: 'Offering', icon: 'gift' };
const TITHE = { slug: 'tithe', name: 'Tithe', icon: 'coins' };
const IKEJA = { slug: 'ikeja', name: 'Ikeja', city: 'Lagos' };

/** A verified Pro organisation's page at `/give/grace-assembly`, as Task 8 answers it. */
const page = (over = {}) => ({
  organisation: {
    slug: 'grace-assembly',
    name: 'Grace Assembly',
    logoPath: null,
    coverPath: null,
    verified: true,
    takingGifts: true,
    look: { style: 'classic', accent: null },
  },
  branch: null,
  branches: null,
  category: null,
  categories: [TITHE, OFFERING],
  askName: false,
  asksPurpose: false,
  quickPicksMinor: ['200000', '500000', '1000000'],
  minMinor: '200000',
  maxMinor: null,
  canonicalPath: '/give/grace-assembly',
  ...over,
});

test('firstStep: the picker first, a branch link at the categories, a category link at the amount', () => {
  assert.equal(firstStep(page({ branches: [IKEJA] })), 'branch');
  assert.equal(firstStep(page({ branch: IKEJA })), 'category');
  assert.equal(firstStep(page({ category: OFFERING })), 'amount');
  // A category link at an organisation with branches: the category is already chosen (§6.1).
  assert.equal(
    firstStep(page({ branches: [IKEJA], category: OFFERING })),
    'amount',
  );
  assert.equal(firstStep(page()), 'category');
});

test('summaryLines names the organisation, the branch and the category; no fee line without a fee', () => {
  const at = page({ branch: IKEJA });
  const lines = summaryLines(
    {
      ...emptyDraft(at, 'link'),
      categorySlug: 'offering',
      amountMinor: 1_000_000n,
    },
    at,
    // TODO(O2): every gift's giver fee is 0 until O2, waived or not (Task 19).
    0n,
  );
  assert.deepEqual(lines, {
    payingTo: 'Paying to Grace Assembly · Ikeja · Offering',
    amount: '₦10,000',
    fee: null,
    total: '₦10,000',
    totalMinor: 1_000_000n,
  });
  const noBranch = summaryLines(
    {
      ...emptyDraft(page(), 'qr'),
      categorySlug: 'tithe',
      amountMinor: 500_000n,
    },
    page(),
    0n,
  );
  assert.equal(noBranch.payingTo, 'Paying to Grace Assembly · Tithe');
  assert.equal(noBranch.total, '₦5,000');
});

// Task 19: the fee line shows only when the giver pays a fee (giverFeeMinor > 0n), and the total
// includes it. No gift has one until O2; this is the line's shape when one does.
test('summaryLines: a fee line only with a fee, and the total is amount plus fee', () => {
  const draft = {
    ...emptyDraft(page(), 'link'),
    categorySlug: 'offering',
    amountMinor: 500_000n,
  };
  const withFee = summaryLines(draft, page(), 7_500n);
  assert.equal(withFee.amount, '₦5,000');
  assert.equal(withFee.fee, '₦75');
  assert.equal(withFee.total, '₦5,075');
  assert.equal(withFee.totalMinor, 507_500n);
  assert.throws(() => summaryLines(draft, page(), -1n), RangeError);
});

test('summaryLines refuses a draft with no category or amount: the summary is never reached without them', () => {
  assert.throws(() =>
    summaryLines(
      { ...emptyDraft(page(), 'link'), amountMinor: 500_000n },
      page(),
      0n,
    ),
  );
  assert.throws(() =>
    summaryLines(
      { ...emptyDraft(page(), 'link'), categorySlug: 'tithe' },
      page(),
      0n,
    ),
  );
});

test('amountProblem: below the platform minimum, above the maximum, or fine', () => {
  assert.equal(amountProblem(199_999n, page()), 'below_min');
  assert.equal(amountProblem(200_000n, page()), null);
  // No maximum set: any amount at or above the minimum.
  assert.equal(amountProblem(999_999_999_999n, page()), null);
  const capped = page({ maxMinor: '5000000' });
  assert.equal(amountProblem(5_000_000n, capped), null);
  assert.equal(amountProblem(5_000_001n, capped), 'above_max');
});

test('emptyDraft starts at the address: its branch and category, nothing typed, contact not shared', () => {
  const draft = emptyDraft(page({ branch: IKEJA, category: OFFERING }), 'qr');
  assert.deepEqual(draft, {
    branchSlug: 'ikeja',
    categorySlug: 'offering',
    amountMinor: null,
    name: '',
    email: '',
    shareContact: false,
    note: '',
    purposeNote: '',
    source: 'qr',
  });
});

test('givingTag is lower-cased, so a mixed-case address shares the tag the API names', () => {
  assert.equal(givingTag('Grace-Assembly'), 'giving:grace-assembly');
});

const GUARD =
  ":not([style*='display: none'], [style*='display:none'], [style*='display: none'] *, [style*='display:none'] *)";

test('givingLook: Classic is today’s site, light, with no Studio fonts', () => {
  const look = givingLook({ style: 'classic', accent: null }, 'Grace Assembly');
  assert.equal(look.mode, 'light');
  assert.equal(look.tokens['--studio-bg'], '#f3f2ee');
  assert.equal(look.tokens['--studio-acc'], '#7a32f9');
  assert.equal(look.fontPreload, null);
  assert.doesNotMatch(look.css, /@font-face/);
  // The site's header takes the page's neutrals (chromeCss), only while the page is on screen.
  assert.ok(
    look.css.startsWith(`html:has(main.giving-public[data-look]${GUARD}){`),
    look.css,
  );
  assert.match(look.css, /--studio-bg:#f3f2ee;/);
});

test('givingLook: a dark style renders in its own mode, as a Studio page does', () => {
  const look = givingLook({ style: 'stage', accent: null }, 'Grace Assembly');
  assert.equal(look.mode, 'dark');
  // Stage's dark neutrals, not its light ones.
  assert.equal(look.tokens['--studio-bg'], '#0f0f12');
  assert.equal(look.tokens['--studio-fg'], '#f4f4f6');
  assert.match(look.css, /--studio-bg:#0f0f12;/);
  // No display face: Studio Inter sets everything, headings at a heavier weight.
  assert.match(look.css, /@font-face\{font-family:'Studio Inter'/);
  assert.match(
    look.css,
    /\.giving-public\[data-look='stage'\]\{--font-editorial:'Studio Inter', 'Studio Inter Fallback', system-ui, sans-serif;/,
  );
  assert.match(look.fontPreload ?? '', /\.woff2$/);
});

test('givingLook: a style with a display face loads it and sets the headings in it', () => {
  const look = givingLook({ style: 'journal', accent: null }, 'Grace Assembly');
  assert.equal(look.mode, 'light');
  assert.match(look.css, /@font-face\{font-family:'Studio Source Serif 4'/);
  assert.match(
    look.css,
    /--font-editorial:'Studio Source Serif 4', 'Studio Source Serif 4 Fallback', Georgia, serif;/,
  );
  assert.match(
    look.css,
    /--font-interface:'Studio Inter', 'Studio Inter Fallback', system-ui, sans-serif;/,
  );
  // Nothing an organisation typed reaches the stylesheet.
  assert.doesNotMatch(look.css, /<|script/i);
});

test('givingImageSource takes only the API’s own giving image addresses', () => {
  const id = '0b7f0a6e-3c1d-4a51-9c84-0d3c4b1e9f10';
  assert.equal(
    givingImageSource(`/v1/giving-images/${id}/logo/3.webp`, 'https://api.x'),
    `https://api.x/v1/giving-images/${id}/logo/3.webp`,
  );
  assert.equal(givingImageSource(null, 'https://api.x'), null);
  assert.equal(
    givingImageSource('https://evil.example/logo.webp', 'https://api.x'),
    null,
  );
  assert.equal(
    givingImageSource(`/v1/giving-images/${id}/other/3.webp`, 'https://api.x'),
    null,
  );
});
