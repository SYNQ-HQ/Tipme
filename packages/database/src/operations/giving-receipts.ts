import type { GiftReceipt, GiftReceiptStatus } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { eq } from 'drizzle-orm';
import type { Database } from '../client.js';
import {
  givingBranches,
  givingCategories,
  givingGifts,
  givingOrganisations,
} from '../schema.js';
import { guarded } from './errors.js';

// TipMe Giving, Task 12 (spec §6.1 "Receipts", §8): what a giver's receipt page reads. The caller
// (the API) has already checked the gift's status token, so this only reads. It selects named
// columns, never the row: the giver's name, note, purpose and sealed email are not in this query,
// so no later edit can leak them through a spread. The status is the row's, and a gift becomes
// `successful` only when the server has read the payment back (Task 18's verification), never here.

/** The giver's receipt, or null for an unknown gift. LEFT JOINs: a branch is optional. */
export function giftReceiptView(
  db: Database,
  giftId: string,
): Promise<GiftReceipt | null> {
  return guarded(async () => {
    const [row] = await db
      .select({
        reference: givingGifts.reference,
        amountMinor: givingGifts.amountMinor,
        createdAt: givingGifts.createdAt,
        status: givingGifts.status,
        organisationName: givingOrganisations.name,
        organisationSlug: givingOrganisations.slug,
        organisationStatus: givingOrganisations.status,
        logoPath: givingOrganisations.logoPath,
        category: givingCategories.name,
        branch: givingBranches.name,
      })
      .from(givingGifts)
      .innerJoin(
        givingOrganisations,
        eq(givingOrganisations.id, givingGifts.organisationId),
      )
      .innerJoin(
        givingCategories,
        eq(givingCategories.id, givingGifts.categoryId),
      )
      .leftJoin(givingBranches, eq(givingBranches.id, givingGifts.branchId))
      .where(eq(givingGifts.id, giftId));
    if (!row) return null;
    return {
      reference: row.reference,
      organisation: {
        name: row.organisationName,
        slug: row.organisationSlug,
        // The public image route serves only a verified organisation's images (G-R14).
        logoPath: row.organisationStatus === 'verified' ? row.logoPath : null,
      },
      branch: row.branch,
      category: row.category,
      amountMinor: String(row.amountMinor),
      createdAt: row.createdAt.toISOString(),
      status: row.status as GiftReceiptStatus,
      paidVia: GIVING_COPY.paidVia(row.organisationName),
    };
  });
}
