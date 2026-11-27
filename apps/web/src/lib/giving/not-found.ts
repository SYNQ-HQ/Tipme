// TipMe Giving, Task 10 (Task 9 review N1). Pure, so unit tests load it.

/**
 * What a 404 from the public giving read means. Only the organisation's own code says an unknown
 * organisation (the switch is on); the switch off answers the plain NOT_FOUND of any unknown path,
 * and the page then shows the site's generic not-found, so nothing hints that Giving exists.
 */
export function givingMissOf(
  code: string | undefined,
): 'organisation' | 'page' {
  return code === 'GIVING_ORGANISATION_NOT_FOUND' ? 'organisation' : 'page';
}
