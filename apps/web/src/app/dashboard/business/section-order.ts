/**
 * Audit #14: a new business needs its bank account early, so Money follows Details, but only while
 * shares are on (`business_shares`). Off, Money has nothing to act on and stays last, as before.
 */
export function orderBusinessSections<T extends { id: string }>(
  sections: readonly T[],
  sharesOn: boolean,
): T[] {
  const money = sections.find((section) => section.id === 'money');
  if (!sharesOn || !money) return [...sections];
  const rest = sections.filter((section) => section !== money);
  const after = rest.findIndex((section) => section.id === 'details');
  return [...rest.slice(0, after + 1), money, ...rest.slice(after + 1)];
}
