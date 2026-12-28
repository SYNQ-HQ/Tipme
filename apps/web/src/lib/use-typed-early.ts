import { useEffect } from 'react';

/**
 * On a slow phone a field is on screen before the page's scripts, and it goes on showing what was
 * typed in that time while the form believes it is empty. Hands that text to the form once, as the
 * page starts.
 */
export function useTypedEarly(
  fieldId: string,
  take: (typed: string) => void,
): void {
  useEffect(() => {
    const field = document.getElementById(fieldId);
    if (field instanceof HTMLInputElement && field.value) take(field.value);
    // Once, on arrival: from here on the field answers for itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
