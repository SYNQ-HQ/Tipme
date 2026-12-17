import { createHmac } from 'node:crypto';

/**
 * `TipMe-Signature` (spec "Webhooks", Signing): `t=<unix seconds>,v1=<hex HMAC-SHA256 of
 * "<t>.<raw body>">`, the mock provider's format, with one `v1` per secret: the current one first,
 * then the previous one while a roll's 24-hour overlap lasts. Receivers accept any matching `v1`.
 */
export function signWebhookBody(
  body: string,
  secrets: readonly string[],
  now: Date,
): string {
  if (secrets.length === 0) throw new Error('no signing secret');
  const t = Math.floor(now.getTime() / 1000);
  return [
    `t=${t}`,
    ...secrets.map(
      (secret) =>
        `v1=${createHmac('sha256', secret).update(`${t}.`).update(body).digest('hex')}`,
    ),
  ].join(',');
}
