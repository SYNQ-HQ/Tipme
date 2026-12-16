/**
 * Which look a receipt wears (owner, 16 Dec 2026): a tip made at a business wears the business
 * look, the /b poster on ink, whoever received it; a personal tip wears the creator's Page Studio
 * style. Told from what the receipt already has: the API's business fields (the note, a team tip,
 * the business's share), or, before those come with the paid tip, the tip form's note on this
 * device that the tip was made at a business (readPendingTip's `business`).
 */
export function receiptScene(
  tip: { businessNote?: unknown; team?: unknown; share?: unknown },
  pendingBusiness: string | null,
): 'ink' | 'studio' {
  return tip.businessNote || tip.team || tip.share || pendingBusiness
    ? 'ink'
    : 'studio';
}
