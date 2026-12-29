/**
 * The bell's open list with the notices that arrived since it was read: newest first, as both are,
 * and once each. A list that hasn't loaded (null) stays that way.
 */
export function withArrivals<T extends { id: string }>(
  listed: readonly T[] | null,
  unread: readonly T[],
): readonly T[] | null {
  if (!listed) return listed;
  const ids = new Set(listed.map(({ id }) => id));
  const arrived = unread.filter(({ id }) => !ids.has(id));
  return arrived.length === 0 ? listed : [...arrived, ...listed];
}
