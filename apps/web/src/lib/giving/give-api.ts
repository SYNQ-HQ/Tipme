import {
  purposeAsked,
  type GiftStart,
  type PublicGivingPage,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { formatNaira } from '../demo-amount.ts';
import { newUuid } from '../random-id.ts';
import type { GiveDraft, GiveStep } from './give-flow.ts';

// TipMe Giving, Task 18 (spec §6.1 step 5): what the give form sends to `POST /v1/gifts`. Pure, so
// it is tested in Node (test/give-api.test.mjs). The rules are the API's own (the shared contract and
// `purposeAsked`): a field the organisation didn't ask for is never sent, and an empty one is left out.

/** This tab's device key for gift starts' limit (§9a): random, per tab, never sent anywhere else. */
export const GIVE_DEVICE_KEY = 'tipme.giving-device';

const text = (value: string) => {
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

/**
 * The request body for this draft at this page. The same `idempotencyKey` is the same gift.
 * `totalMinor` is the total the summary showed (the amount plus `giverFeeMinor`, Task 19).
 */
export function giftStartBody(
  draft: GiveDraft,
  page: PublicGivingPage,
  idempotencyKey: string,
  giverFeeMinor: bigint,
): GiftStart {
  if (draft.categorySlug === null || draft.amountMinor === null)
    throw new Error('a gift needs a category and an amount');
  const name = page.askName ? text(draft.name) : undefined;
  const email = text(draft.email);
  const note = text(draft.note);
  const purposeNote = purposeAsked({
    asksPurpose: page.asksPurpose,
    categorySlug: draft.categorySlug,
  })
    ? text(draft.purposeNote)
    : undefined;
  const branch =
    draft.branchSlug !== null && page.branch?.slug === draft.branchSlug
      ? draft.branchSlug
      : undefined;
  return {
    organisation: page.organisation.slug,
    ...(branch ? { branch } : {}),
    category: draft.categorySlug,
    amountMinor: draft.amountMinor.toString(),
    totalMinor: (draft.amountMinor + giverFeeMinor).toString(),
    ...(name ? { name } : {}),
    ...(email ? { email } : {}),
    shareContact: draft.shareContact && email !== undefined,
    ...(note ? { note } : {}),
    ...(purposeNote ? { purposeNote } : {}),
    source: draft.source,
    idempotencyKey,
  };
}

/**
 * The giver's fee after a GIVING_TOTAL_CHANGED refusal: the server's total now (`giverTotalMinor`,
 * digits) less the amount; null when the refusal carries nothing usable (the summary stays as it is).
 */
export function feeAfterTotalChanged(
  amountMinor: bigint,
  giverTotalMinor: string | undefined,
): bigint | null {
  if (giverTotalMinor === undefined || !/^\d{1,15}$/.test(giverTotalMinor))
    return null;
  const fee = BigInt(giverTotalMinor) - amountMinor;
  return fee < BigInt(0) ? null : fee;
}

/** The tab's device key, made once; undefined when the browser keeps no session storage. */
export function giveDeviceKey(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined,
): string | undefined {
  try {
    const kept = storage?.getItem(GIVE_DEVICE_KEY);
    if (kept && /^[A-Za-z0-9_-]{16,64}$/.test(kept)) return kept;
    // newUuid: crypto.randomUUID is missing on older browsers and in non-secure contexts.
    const made = newUuid().replaceAll('-', '');
    storage?.setItem(GIVE_DEVICE_KEY, made);
    return storage ? made : undefined;
  } catch {
    return undefined;
  }
}

/** What the giver reads when a gift didn't start, by the API's code. Never the partner's name. */
export function giveRefusal(
  code: string,
  organisation: string,
  page: PublicGivingPage,
): string {
  const copy = GIVING_COPY.page;
  switch (code) {
    case 'NETWORK':
      return copy.giveNetwork;
    case 'RATE_LIMITED':
      return copy.giveRateLimited;
    case 'GIVING_NOT_TAKING_GIFTS':
      return GIVING_COPY.notTakingGifts(organisation);
    case 'GIVING_AMOUNT_TOO_SMALL':
      return copy.belowMinimum(formatNaira(page.minMinor));
    case 'GIVING_AMOUNT_TOO_LARGE':
      return page.maxMinor === null
        ? GIVING_COPY.errors.amountTooLarge
        : copy.aboveMaximum(formatNaira(page.maxMinor));
    case 'GIVING_COLLECTION_NOT_CHOSEN':
      return GIVING_COPY.errors.collectionNotChosen;
    case 'GIVING_TOTAL_CHANGED':
      return GIVING_COPY.errors.totalChanged;
    // Never "try again" where a retry can't succeed (review B minor 2).
    case 'GIVING_CATEGORY_NOT_FOUND':
      return copy.categoryGone;
    case 'GIVING_ORGANISATION_NOT_FOUND':
    case 'NOT_FOUND':
      return GIVING_COPY.notTakingGifts(organisation);
    default:
      return copy.giveOther;
  }
}

/**
 * Where the giver goes after a refusal: back to the categories when the one chosen closed while
 * the page was open (to choose another); null to stay on the summary.
 */
export function refusalStep(code: string): GiveStep | null {
  return code === 'GIVING_CATEGORY_NOT_FOUND' ? 'category' : null;
}
