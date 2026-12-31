import type { InvitationRow } from '@tipme/contracts';

/** Who an invitation is for: an address, a page, or whoever opens the link. */
export const invited = (row: InvitationRow) =>
  row.target === 'email'
    ? (row.email ?? 'By email')
    : row.target === 'user'
      ? row.handle
        ? `@${row.handle}`
        : 'A TipMe page'
      : 'A link you made';
export const ASK_TIPME =
  'To remove another owner, ask TipMe. We check with both of you first.';
