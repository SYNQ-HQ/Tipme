// Ops → Visibility's words (moved unchanged from app/ops/visibility/page.tsx for the poster
// Visibility, plan 2026-12-14-ops-poster-platform). Relative imports only: node --test reads this file.

export const CHANNELS: Record<string, string> = {
  qr: 'QR code',
  link: 'Shared link',
  instagram: 'Instagram',
  x: 'X',
  facebook: 'Facebook',
  whatsapp: 'WhatsApp',
  search: 'Search',
  direct: 'Direct',
  other: 'Other',
};
export const SHARING: Record<string, string> = {
  qr_scanned: 'QR codes scanned',
  qr_downloaded: 'QR images saved',
  qr_printed: 'QR cards printed',
  recipient_shared_link: 'Links shared by recipients',
  report_shared: 'Weekly reports shared',
  moment_shared: 'Moments shared',
};
export const shortDate = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(
    new Date(`${iso}T12:00:00Z`),
  );
