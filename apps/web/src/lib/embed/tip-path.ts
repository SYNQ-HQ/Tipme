/** The tip page a tap opens: the page, plus the chosen starting amount and the link's tag. */
export function tipPath(
  handle: string,
  amountMinor: number | null,
  tag: string | null,
): string {
  const query = new URLSearchParams();
  if (amountMinor !== null) query.set('amount', String(amountMinor / 100));
  if (tag) query.set('src', tag);
  const search = query.toString();
  return `/@${handle}${search ? `?${search}` : ''}`;
}
