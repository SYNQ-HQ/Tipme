export type MockCheckoutKind = 'pro' | 'gift' | 'tip';

/**
 * What a pretend checkout pays for. A direct gift and a Pro month say so in their reference; a You
 * collect gift's (`platform:mock_collect_…`) looks like a collect tip's, so it is told by the
 * summary's `methods`, which the server only sends for a gift.
 */
export function mockCheckoutKind(
  reference: string,
  summary: { methods?: readonly string[] } | null,
): MockCheckoutKind {
  if (reference.startsWith('mock_pro_')) return 'pro';
  if (reference.startsWith('mock_gift_') || summary?.methods) return 'gift';
  return 'tip';
}
