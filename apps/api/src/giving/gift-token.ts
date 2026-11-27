import {
  createStatusToken,
  verifyStatusToken,
} from '../checkout/status-token.js';

// TipMe Giving, Task 12: a gift's receipt token is the status token over `gift:<giftId>`. The prefix
// keeps it apart from a tip's token (the HMAC over the bare tip id): a token made for a tip whose id
// equals a gift's id opens nothing here, and a gift's opens no tip. Nothing is stored.

export const giftTokenOf = (secret: string, giftId: string): string =>
  createStatusToken(secret, `gift:${giftId}`);

export const verifyGiftToken = (
  secret: string,
  giftId: string,
  token: string,
): boolean => verifyStatusToken(secret, `gift:${giftId}`, token);
