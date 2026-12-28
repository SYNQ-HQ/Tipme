import { z } from 'zod';
import { CodedHttpException } from '../http/coded.exception.js';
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

const giftIdSchema = z.uuid();

/**
 * Only the holder of the gift's token goes on. A missing or wrong token, and an id that is not one,
 * read exactly as an unknown gift (404).
 */
export function requireGiftToken(
  secret: string,
  giftId: string,
  authorization: string | undefined,
): void {
  const token = /^Bearer ([A-Za-z0-9_-]{1,128})$/.exec(
    authorization ?? '',
  )?.[1];
  if (
    !token ||
    !giftIdSchema.safeParse(giftId).success ||
    !verifyGiftToken(secret, giftId, token)
  )
    throw new CodedHttpException(404, 'NOT_FOUND');
}
