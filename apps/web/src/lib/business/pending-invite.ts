/**
 * The staff invitation typed when Free was full (board BP2, 22 Dec 2026): kept in this tab only, for
 * the person who typed it and that business, and offered again once there is room. Signing out clears it. Storage can be blocked: then it is simply not kept.
 */
export interface PendingInvite {
  email: string;
  locationId: string;
}

const PREFIX = 'tipme:business-invite:';
const key = (person: string, businessId: string) =>
  `${PREFIX}${person}:${businessId}`;

/** True when it was kept, so the screen only says so when it is. */
export function keepPendingInvite(
  person: string,
  businessId: string,
  invite: PendingInvite,
): boolean {
  try {
    window.sessionStorage.setItem(
      key(person, businessId),
      JSON.stringify(invite),
    );
    return true;
  } catch {
    return false;
  }
}

export function readPendingInvite(
  person: string,
  businessId: string,
): PendingInvite | null {
  try {
    const kept: unknown = JSON.parse(
      window.sessionStorage.getItem(key(person, businessId)) ?? 'null',
    );
    if (typeof kept !== 'object' || kept === null) return null;
    const { email, locationId } = kept as Record<string, unknown>;
    return typeof email === 'string' && typeof locationId === 'string'
      ? { email, locationId }
      : null;
  } catch {
    return null;
  }
}

export function forgetPendingInvite(person: string, businessId: string): void {
  try {
    window.sessionStorage.removeItem(key(person, businessId));
  } catch {
    // Nothing kept.
  }
}

/** On signing out: the tab may be someone else's next. */
export function forgetAllPendingInvites(): void {
  try {
    const { sessionStorage: tab } = window;
    Array.from({ length: tab.length }, (_, i) => tab.key(i))
      .filter((name) => name?.startsWith(PREFIX))
      .forEach((name) => tab.removeItem(name!));
  } catch {
    // Nothing kept.
  }
}
