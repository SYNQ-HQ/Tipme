/**
 * The poster first-day list's line under its heading. While the page is offline there is none:
 * Home's sentence already says "Put your page online to start getting tips." beside the list
 * (audit #17; said once, CI on PR #538 after the list moved up beside it).
 */
export function firstDayLede(input: {
  pageReady: boolean;
  offline: boolean;
}): string | null {
  if (input.pageReady)
    return 'Your page is live. Share your link or QR code so supporters can find you.';
  if (input.offline) return null;
  return 'Set up the page supporters will see, then share your link or QR code.';
}
