/**
 * The website hands its form what was typed before the page's scripts ran. A phone draws a field and the
 * code behind it together, so there is nothing to hand over.
 */
export function useTypedEarly(
  fieldId: string,
  take: (typed: string) => void,
): void {
  void fieldId;
  void take;
}
