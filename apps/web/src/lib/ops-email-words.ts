// Ops → Email's words (moved unchanged from app/ops/email/page.tsx for the poster Email, plan
// 2026-12-14-ops-poster-platform): today's page and the poster read the same ones. Relative imports
// only: node --test reads this file.

export const PERIODS: Record<string, { label: string; versus: string }> = {
  today: { label: 'Today', versus: 'all of yesterday' },
  yesterday: { label: 'Yesterday', versus: 'the day before' },
  this_week: { label: 'This week', versus: 'the same days last week' },
  last_week: { label: 'Last week', versus: 'the week before' },
  this_month: { label: 'This month', versus: 'the same days last month' },
  last_month: { label: 'Last month', versus: 'the month before' },
};
export const STATUSES = [
  'queued',
  'sent',
  'failed',
  'bounced',
  'complained',
  'suppressed',
  'skipped',
  'expired',
];
export const EVENT_LABELS: Record<string, string> = {
  queued: 'Queued',
  sent: 'Sent',
  send_failed: 'A send attempt failed',
  delivered: 'Delivered',
  opened: 'Opened',
  clicked: 'Clicked',
  soft_bounce: 'Bounced for now',
  hard_bounce: 'Bounced permanently',
  complaint: 'Marked as spam',
  suppressed: 'Not sent: address blocked',
  skipped_preference: 'Not sent: turned off by the person',
  expired: 'Not sent: its code had expired',
};
export const typeLabel = (type: string) => {
  const words = type.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};
export const number = new Intl.NumberFormat('en');
export const rate = (value: number | null) =>
  value === null ? 'None sent' : `${Math.round(value * 100)}%`;

export function change(pct: number | null, versus: string) {
  if (pct === null) return `Nothing to compare with ${versus}`;
  return `${pct > 0 ? '+' : ''}${pct}% vs ${versus}`;
}
