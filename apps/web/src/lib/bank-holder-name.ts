/**
 * The account holder's name as the bank gave it (owner, 13 Dec 2026), for the poster Withdraw and
 * Settings bank rows only. Nothing when none is stored: no placeholder, no invented name.
 */
export function holderName(name: string | null | undefined): string | null {
  const trimmed = name?.trim();
  return trimmed ? trimmed : null;
}

/** The reference's Settings sub-line ("SAVIOUR EKING · Verified"); the state alone without a name. */
export function holderStatusLine(
  name: string | null | undefined,
  status: string,
): string {
  const shown = holderName(name);
  if (!shown) return status;
  return status ? `${shown} · ${status}` : shown;
}
