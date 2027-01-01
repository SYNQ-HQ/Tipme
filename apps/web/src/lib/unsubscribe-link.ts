/**
 * Whether a "stop these emails" link came from a business's accountant's email (ADR-0028). Read from the
 * link itself, only to choose the words: the API checks the link's signature before it changes anything.
 */
export function isAccountantsEmail(token: string): boolean {
  try {
    const body = token.split('.')[0]!.replace(/-/g, '+').replace(/_/g, '/');
    return atob(body).endsWith(':accountant_report_ready');
  } catch {
    return false;
  }
}
