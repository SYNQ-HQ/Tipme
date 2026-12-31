// The shared editor reads sign-up's `?template=`, and Home's `?style=`, from the page's address. A phone has the
// address as a route's own parameters, so it is put there for that one read and taken away again.
export function lendAddress(name: 'template' | 'style', value: string): void {
  const query = `?${name}=${encodeURIComponent(value)}`;
  window.location.search = query;
  window.location.href = `${window.location.origin}/dashboard/studio${query}`;
}
export function takeAddressBack(): void {
  window.location.search = '';
  window.location.href = `${window.location.origin}/`;
}
