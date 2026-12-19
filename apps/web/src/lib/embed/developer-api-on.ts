/**
 * Whether the live developer API is open (the `developer_api` switch), from the API's public
 * /health/release. Anything unreadable is off, so /embed/<handle> answers 404 rather than open.
 */
export function developerApiOn(release: unknown): boolean {
  return (
    typeof release === 'object' &&
    release !== null &&
    (release as { developerApi?: unknown }).developerApi === true
  );
}
