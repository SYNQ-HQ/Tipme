/** What a page says as its heart is squeezed. */
export function squeezeWords(count: number): string {
  if (count < 1) return '';
  if (count === 1) return 'That tickles.';
  return count === 10
    ? '10 squeezes. You have a good heart.'
    : `${count} squeezes`;
}
