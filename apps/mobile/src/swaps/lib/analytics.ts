// The app counts nothing yet: what a phone app may measure is the owner's to decide (D-07 is open).
// The same names as the website's, so the shared logic runs unchanged.
export const returningVisitor = (): true | undefined => undefined;
export const track = (..._event: unknown[]): void => undefined;
export const trackOwnPage = (..._event: unknown[]): void => undefined;
export const visitChannel = (_handle: string): undefined => undefined;
export const recipientReturned = (): void => undefined;
export const profileViewed = (_handle: string): void => undefined;
export const reportVital = (_metric: unknown): void => undefined;
