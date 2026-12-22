/**
 * The staff invitation typed when Free was full (board BP2, 22 Dec 2026): kept in this tab only, per
 * business, and offered again once there is room. Storage can be blocked: then it is simply not kept.
 */
export interface PendingInvite {
  email: string;
  locationId: string;
}

const key = (businessId: string) => `tipme:business-invite:${businessId}`;

/** True when it was kept, so the screen only says so when it is. */
export function keepPendingInvite(
  businessId: string,
  invite: PendingInvite,
): boolean {
  try {
    window.sessionStorage.setItem(key(businessId), JSON.stringify(invite));
    return true;
  } catch {
    return false;
  }
}

export function readPendingInvite(businessId: string): PendingInvite | null {
  try {
    const kept: unknown = JSON.parse(
      window.sessionStorage.getItem(key(businessId)) ?? 'null',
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

export function forgetPendingInvite(businessId: string): void {
  try {
    window.sessionStorage.removeItem(key(businessId));
  } catch {
    // Nothing kept.
  }
}
