/** Anything that looks like a phone or tablet; the user agent itself is never stored. */
const MOBILE = /Mobi|Android|iPhone|iPad|iPod/i;

export function deviceOf(userAgent?: string): 'mobile' | 'desktop' {
  return MOBILE.test(userAgent ?? '') ? 'mobile' : 'desktop';
}

/** False when the browser said "don't track me" (Global Privacy Control or Do Not Track). */
export function mayMeasure(headers: { gpc?: string; dnt?: string }): boolean {
  return headers.gpc !== '1' && headers.dnt !== '1';
}
