import type { PublicGivingPage } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { formatNaira } from '../demo-amount.ts';

// TipMe Giving, Task 9 (spec §6.1): the giver's steps, worked out from the page the API resolved.
// Pure, so it is tested in Node (test/give-flow.test.mjs). The server checks every amount again
// when a gift starts (Task 18); this only stops obvious mistakes early.

/** Set by the branch picker so the branch's page moves focus to its first question. */
export const GIVING_FOCUS_KEY = 'tipme:giving-focus';

export type GiveStep = 'branch' | 'category' | 'amount' | 'details' | 'summary';

/**
 * Where a giver starts: a category link at the amount (§6.1 "the category is already chosen"),
 * the branch picker when the organisation's link has one, otherwise the categories.
 */
export function firstStep(page: PublicGivingPage): GiveStep {
  if (page.category) return 'amount';
  if (page.branches) return 'branch';
  return 'category';
}

export interface GiveDraft {
  branchSlug: string | null;
  categorySlug: string | null;
  /** Kobo. */
  amountMinor: bigint | null;
  /** Only asked for when the organisation turned on "ask for name" (§8). */
  name: string;
  /** For the receipt only; the organisation sees it only with `shareContact` (§8). */
  email: string;
  shareContact: boolean;
  note: string;
  /** "Other" with the organisation's purpose question on (§6.3). */
  purposeNote: string;
  /** `qr` when the address had `?src=qr` (the printed codes, Task 10). */
  source: 'qr' | 'link';
}

/** A draft at the address the giver opened: its branch and category, nothing typed yet. */
export function emptyDraft(
  page: PublicGivingPage,
  source: GiveDraft['source'],
): GiveDraft {
  return {
    branchSlug: page.branch?.slug ?? null,
    categorySlug: page.category?.slug ?? null,
    amountMinor: null,
    name: '',
    email: '',
    shareContact: false,
    note: '',
    purposeNote: '',
    source,
  };
}

/** The platform minimum (the API sends `FEE_POLICY_*.minTipMinor`) and the staff maximum, if set. */
export function amountProblem(
  amountMinor: bigint,
  page: PublicGivingPage,
): 'below_min' | 'above_max' | null {
  if (amountMinor < BigInt(page.minMinor)) return 'below_min';
  if (page.maxMinor !== null && amountMinor > BigInt(page.maxMinor))
    return 'above_max';
  return null;
}

/** The category the draft names, from the page's own list (or the link's). */
export function categoryOf(draft: GiveDraft, page: PublicGivingPage) {
  if (draft.categorySlug === null) return null;
  if (page.category?.slug === draft.categorySlug) return page.category;
  return (
    page.categories.find((category) => category.slug === draft.categorySlug) ??
    null
  );
}

/**
 * The giver's fee on a gift (Task 19): 0 on every gift, waived or not, until O2 decides who pays it.
 * TODO(O2): once the giver can pay one, it comes from the server's price (`priceGift`, with the Giving
 * fee waiver in force), as the withdrawal fee comes from its quote; the start refuses a total the
 * giver didn't see (GIVING_TOTAL_CHANGED), and that refusal carries the total charged now, which the
 * summary then shows (give-form, `feeAfterTotalChanged`), so the giver never loops on a stale one.
 */
export const GIVER_FEE_MINOR = BigInt(0);

/**
 * The summary shown before paying (§6.1 step 5). The fee line shows only when the giver pays a fee
 * (`giverFeeMinor > 0n`); the total is the amount plus it, and is what the start sends.
 */
export function summaryLines(
  draft: GiveDraft,
  page: PublicGivingPage,
  giverFeeMinor: bigint,
): {
  payingTo: string;
  amount: string;
  fee: string | null;
  total: string;
  totalMinor: bigint;
} {
  const category = categoryOf(draft, page);
  if (!category || draft.amountMinor === null)
    throw new Error('a summary needs a category and an amount');
  if (giverFeeMinor < BigInt(0))
    throw new RangeError('a fee is never negative');
  const branch =
    draft.branchSlug !== null && page.branch?.slug === draft.branchSlug
      ? page.branch.name
      : undefined;
  const totalMinor = draft.amountMinor + giverFeeMinor;
  return {
    payingTo: GIVING_COPY.payingTo(
      page.organisation.name,
      category.name,
      branch,
    ),
    amount: formatNaira(draft.amountMinor),
    fee: giverFeeMinor > BigInt(0) ? formatNaira(giverFeeMinor) : null,
    total: formatNaira(totalMinor),
    totalMinor,
  };
}
