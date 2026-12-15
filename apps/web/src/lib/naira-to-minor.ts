/**
 * Whole naira typed by staff, as minor units; null when it isn't a whole amount. Zero stays "0"
 * (the API refuses "000": no leading zeros).
 */
export const nairaToMinor = (text: string): string | null => {
  const clean = text.replace(/[₦,\s]/g, '');
  if (clean === '0') return '0';
  return /^[1-9][0-9]{0,9}$/.test(clean) ? `${clean}00` : null;
};
