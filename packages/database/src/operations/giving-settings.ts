import {
  GIVING_DOCUMENT_KINDS,
  type GivingDocumentKind,
} from '@tipme/contracts';
import { GIVING_DEFAULT_GRACE_DAYS } from '@tipme/domain';
import { desc, lte } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { givingSettings } from '../schema.js';
import { guarded } from './errors.js';

// TipMe Giving's ops settings (ruling G-R7: read here from Task 5; Task 16 adds the setter and its
// screen). Append-only like `plan_fee_rates`: the row in force is the latest whose `effective_from`
// has passed, and with none the coded defaults apply.

export interface GivingSettingsInForce {
  /** Days a lapsed Pro organisation keeps Pro (§7.1). */
  graceDays: number;
  /** The largest gift, in kobo; null means none beyond the input bound, as for tips (plan G5). */
  maxGiftMinor: bigint | null;
  /** What an organisation sends to be verified (§6.2). TODO(O1): option A adds the partner's business checks. */
  requiredDocuments: GivingDocumentKind[];
}

const DEFAULT_DOCUMENTS: readonly GivingDocumentKind[] = [
  'registration_certificate',
  'proof_of_authority',
];
export const GIVING_SETTINGS_DEFAULTS: Readonly<GivingSettingsInForce> =
  Object.freeze({
    graceDays: GIVING_DEFAULT_GRACE_DAYS,
    maxGiftMinor: null,
    requiredDocuments: [...DEFAULT_DOCUMENTS],
  });

const KNOWN: ReadonlySet<string> = new Set(GIVING_DOCUMENT_KINDS);

export function givingSettingsInForce(
  db: Database | Tx,
  now: Date = new Date(),
): Promise<GivingSettingsInForce> {
  return guarded(async () => {
    const [row] = await db
      .select({
        graceDays: givingSettings.graceDays,
        maxGiftMinor: givingSettings.maxGiftMinor,
        requiredDocuments: givingSettings.requiredDocuments,
      })
      .from(givingSettings)
      .where(lte(givingSettings.effectiveFrom, now))
      .orderBy(
        desc(givingSettings.effectiveFrom),
        desc(givingSettings.createdAt),
      )
      .limit(1);
    if (!row)
      return {
        ...GIVING_SETTINGS_DEFAULTS,
        requiredDocuments: [...GIVING_SETTINGS_DEFAULTS.requiredDocuments],
      };
    return {
      graceDays: row.graceDays,
      maxGiftMinor: row.maxGiftMinor,
      // The column has no check on its values; an unknown kind could never be uploaded, so it is dropped.
      requiredDocuments: row.requiredDocuments.filter(
        (kind): kind is GivingDocumentKind => KNOWN.has(kind),
      ),
    };
  });
}
