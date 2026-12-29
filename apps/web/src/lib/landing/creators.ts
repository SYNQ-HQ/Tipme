// The "Real people. Real tips." strip. ADD REAL CREATORS HERE, with each person's permission.
// name: their display name. handle: their TipMe handle without the @ (it links to /@handle).
// role and city: a short line about them. photo: an image address (portrait, about 600 x 800).
// Leave name, handle or photo empty and that card is a placeholder. While any card is one, the whole
// strip stays off the home page (creatorsReady), so swap or remove every empty card.

export interface Creator {
  name: string;
  handle: string;
  role: string;
  /** Shown after the role ("Barber · Uyo"). */
  city?: string;
  photo: string;
}

export const CREATORS: Creator[] = [
  { name: '', handle: '', role: 'Barber', city: 'Uyo', photo: '' },
  { name: '', handle: '', role: 'DJ', city: 'Lagos', photo: '' },
  { name: '', handle: '', role: 'Streamer', city: 'Abuja', photo: '' },
  { name: '', handle: '', role: 'Waiter', city: 'Port Harcourt', photo: '' },
  { name: '', handle: '', role: 'Makeup artist', city: 'Lagos', photo: '' },
  { name: '', handle: '', role: 'Musician', city: 'Enugu', photo: '' },
  { name: '', handle: '', role: 'Photographer', city: 'Ibadan', photo: '' },
  { name: '', handle: '', role: 'Hotel staff', city: 'Calabar', photo: '' },
];

/** A card with any of name, handle or photo missing shows as a placeholder. */
export function isPlaceholder(c: Creator): boolean {
  return !c.name || !c.handle || !c.photo;
}

/** The strip shows only once every card is a real person (owner, 29 Dec 2026). */
export function creatorsReady(list: readonly Creator[]): boolean {
  return list.length > 0 && !list.some(isPlaceholder);
}
