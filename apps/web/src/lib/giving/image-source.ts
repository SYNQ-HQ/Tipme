/** An organisation's logo or cover as the API serves it (Task 3); anything else is dropped. */
export function givingImageSource(
  path: string | null | undefined,
  apiOrigin: string,
): string | null {
  return path &&
    /^\/v1\/giving-images\/[0-9a-f-]{36}\/(?:logo|cover)\/\d+\.webp$/.test(path)
    ? `${apiOrigin}${path}`
    : null;
}
