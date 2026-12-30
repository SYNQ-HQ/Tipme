// The shared editor reads sign-up's `?template=` from the page's address. A phone has the address as a
// route's own parameter, so it is put there for that one read and taken away again.
export function lendTemplate(template: string): void {
  const query = `?template=${encodeURIComponent(template)}`;
  window.location.search = query;
  window.location.href = `${window.location.origin}/dashboard/studio${query}`;
}
export function takeTemplateBack(): void {
  window.location.search = '';
  window.location.href = `${window.location.origin}/`;
}
