import type { MyBusinessRoles } from '@tipme/contracts';

/** A business the signed-in person manages (their roles read). */
export type ManagedBusiness = MyBusinessRoles['manages'][number];

/**
 * The business page's note for its own managers (BusinessProfile board, section 3): the board's
 * three wordings, and one for a verified business with every place closed. Shared by today's note
 * and the poster page's (public board B1, 16 Dec 2026).
 */
export function managerNoteWording(
  managed: Pick<ManagedBusiness, 'name' | 'status'>,
  shown: 'places' | 'unavailable',
): string {
  if (shown === 'places')
    return `This is what customers see at your address. Only managers of ${managed.name} see this note.`;
  if (managed.status === 'pending')
    return `Customers see the screen below until TipMe verifies ${managed.name}. Only managers see this note.`;
  if (managed.status === 'suspended')
    return `Customers see the screen below while TipMe has paused ${managed.name}. Your dashboard says why.`;
  return `Customers see the screen below while none of ${managed.name}’s places is open. Only managers see this note.`;
}
