// The poster Home's notices as the reference's banners (plan 2026-12-12-dashboard-home-fidelity,
// Task 5). Relative imports only: node --test reads this file.

export type BannerIcon = 'shield' | 'lock' | 'clock' | 'info' | 'pause';

/**
 * The icon tile of a notice, from its id: the account's recovery email is a shield (as the
 * reference's); checks of who someone is, or of their details, a lock; a paused or offline page a
 * pause; everything else an info mark.
 */
export function bannerIcon(id: string): BannerIcon {
  if (id.includes('recovery_email')) return 'shield';
  if (/identity|check|verify/.test(id)) return 'lock';
  if (id === 'page_offline' || id.includes('paused')) return 'pause';
  return 'info';
}
