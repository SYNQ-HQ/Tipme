import {
  givingInside,
  givingPartOf,
  type GivingInside,
  type GivingPart,
} from '@/lib/redesign-giving';

export type Asked = {
  part: GivingPart;
  inside: GivingInside | null;
  /** The bank itself, or how gifts reach them: its sheet is open at once. */
  open: 'bank' | 'route' | null;
};
const INSIDES: readonly string[] = ['check', 'look', 'ask'];

/** What an address asks for: the website's own names, today's and the older ones mails still use. */
export function askedPlace(name: string | undefined): Asked | null {
  if (!name) return null;
  if (INSIDES.includes(name))
    return { part: 'details', inside: name as GivingInside, open: null };
  const part = givingPartOf(`#${name}`);
  return (
    part && {
      part,
      inside: givingInside(`#${name}`),
      open: name === 'bank' || name === 'route' ? name : null,
    }
  );
}
