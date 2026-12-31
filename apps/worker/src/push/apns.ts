import { createPrivateKey } from 'node:crypto';
import { connect, constants, type ClientHttp2Session } from 'node:http2';
import type { PhoneAlertData } from '@tipme/contracts';
import type { PhoneAlert, PhoneAlertAnswer } from '@tipme/database';
import { signJwt } from '@tipme/payments';

/** Sends one alert to one phone, by its company's own service (ADR-0020). */
export interface PhoneSender {
  send(alert: PhoneAlert): Promise<PhoneAlertAnswer>;
  close(): void;
}

/** After this long nobody wants to be woken by it: the bell and the email have told it. */
export const ALERT_TTL_SECONDS = 86_400;

export const tapData = ({ kind, href }: PhoneAlert): PhoneAlertData => ({
  kind,
  href,
});

/** The App Store's phones, then phones running a build from Xcode. A token works at one of them only. */
const ORIGINS = [
  'https://api.push.apple.com',
  'https://api.sandbox.push.apple.com',
] as const;
/** Apple refuses a signature over an hour old, and one made anew more than every 20 minutes. */
const SIGNATURE_MS = 45 * 60_000;

/** Apple's push service: HTTP/2, one connection kept open to each address. */
export function createApnsSender(options: {
  teamId: string;
  keyId: string;
  /** The .p8 file's contents. */
  privateKey: string;
  /** The app's id. */
  topic: string;
  origins?: readonly [live: string, trial: string];
  timeoutMs?: number;
  now?: () => Date;
}): PhoneSender {
  const key = createPrivateKey(options.privateKey);
  const [live, trial] = options.origins ?? ORIGINS;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const now = options.now ?? (() => new Date());
  const open = new Map<string, ClientHttp2Session>();
  let signed: { token: string; at: number } | null = null;

  const signature = (): string => {
    const at = now().getTime();
    if (!signed || at - signed.at >= SIGNATURE_MS)
      signed = {
        token: signJwt(
          { alg: 'ES256', kid: options.keyId },
          { iss: options.teamId, iat: Math.floor(at / 1000) },
          key,
        ),
        at,
      };
    return signed.token;
  };

  const sessionTo = (origin: string): ClientHttp2Session => {
    const kept = open.get(origin);
    if (kept && !kept.closed && !kept.destroyed) return kept;
    const session = connect(origin);
    const forget = () => {
      if (open.get(origin) === session) open.delete(origin);
    };
    session.on('error', forget);
    session.on('close', forget);
    // Apple is closing it: what is under way finishes, the next alert opens another.
    session.on('goaway', forget);
    // An open connection alone never keeps the worker alive.
    session.unref();
    open.set(origin, session);
    return session;
  };

  /** Apple's status and reason; null when it gave none. */
  const ask = (
    origin: string,
    alert: PhoneAlert,
  ): Promise<{ status: number; reason: string } | null> =>
    new Promise((resolve) => {
      const session = sessionTo(origin);
      const stream = session.request({
        [constants.HTTP2_HEADER_METHOD]: 'POST',
        [constants.HTTP2_HEADER_PATH]: `/3/device/${encodeURIComponent(alert.token)}`,
        authorization: `bearer ${signature()}`,
        'apns-topic': options.topic,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'apns-expiration': String(
          Math.floor(now().getTime() / 1000) + ALERT_TTL_SECONDS,
        ),
        'apns-id': alert.id,
        // Sent twice, it shows once.
        'apns-collapse-id': alert.id,
      });
      let status = 0;
      let text = '';
      stream.setEncoding('utf8');
      stream.on('response', (headers) => {
        status = Number(headers[constants.HTTP2_HEADER_STATUS]);
      });
      stream.on('data', (chunk: string) => (text += chunk));
      stream.on('error', () => resolve(null));
      stream.on('close', () => {
        if (status === 0) return resolve(null);
        let reason = '';
        try {
          reason = String(
            (JSON.parse(text) as { reason?: unknown }).reason ?? '',
          );
        } catch {
          // Accepted, it says nothing.
        }
        resolve({ status, reason });
      });
      stream.setTimeout(timeoutMs, () => {
        stream.close(constants.NGHTTP2_CANCEL);
        // A connection that went quiet is not worth keeping.
        session.destroy();
      });
      stream.end(
        JSON.stringify({
          aps: {
            alert: { title: alert.title, body: alert.body },
            sound: 'default',
            'thread-id': alert.kind,
          },
          // Where the app's notification package looks for what came with it.
          body: tapData(alert),
        }),
      );
    });

  return {
    async send(alert) {
      let answer = await ask(live, alert);
      if (answer?.reason === 'BadDeviceToken') answer = await ask(trial, alert);
      if (!answer) return 'retry';
      const { status, reason } = answer;
      if (status === 200) return 'sent';
      if (
        status === 410 ||
        reason === 'BadDeviceToken' ||
        reason === 'DeviceTokenNotForTopic'
      )
        return 'gone';
      // 403 is TipMe's own key: once it is put right, the phone still wants its news.
      return status === 403 || status === 429 || status >= 500
        ? 'retry'
        : 'refused';
    },
    close() {
      for (const session of open.values()) session.destroy();
      open.clear();
    },
  };
}
