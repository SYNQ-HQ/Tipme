import { useEffect } from 'react';

/**
 * On a phone the bar with Tip or Give steps aside while a field has focus (CSS). Android's back
 * gesture closes the keyboard but leaves the field focused, which would leave the bar away: end the
 * editing too. Shared by the tip form and the redesigned giving form.
 */
export function useEndTyping(on = true) {
  useEffect(() => {
    const view = window.visualViewport;
    if (!on || !view) return;
    let { height, scale } = view;
    const resized = () => {
      const grew = view.height - height > 120 && view.scale === scale;
      ({ height, scale } = view);
      const field = document.activeElement;
      if (
        grew &&
        matchMedia('(max-width: 860px)').matches &&
        field instanceof HTMLElement &&
        field.matches('input:not([type="radio"], [type="checkbox"]), textarea')
      )
        field.blur();
    };
    view.addEventListener('resize', resized);
    return () => view.removeEventListener('resize', resized);
  }, [on]);
}
