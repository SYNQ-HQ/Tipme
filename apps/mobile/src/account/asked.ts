/** What a sign-up link asked for ("for=business", "handle=ada"), where the shared flow reads it. */
export function putAsked(asked: { for?: string; handle?: string }): void {
  const kept = new URLSearchParams();
  if (asked.for) kept.set('for', asked.for);
  if (asked.handle) kept.set('handle', asked.handle);
  const search = kept.toString();
  location.search = search && `?${search}`;
}
