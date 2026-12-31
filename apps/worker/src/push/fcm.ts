import { askStore, googleAccess } from '@tipme/payments';
import { z } from 'zod';
import { ALERT_TTL_SECONDS, tapData, type PhoneSender } from './apns.js';

const refusalSchema = z.object({
  error: z.object({
    details: z
      .array(z.object({ errorCode: z.string().optional() }))
      .default([]),
  }),
});

/** Google's push service (Firebase Cloud Messaging, HTTP v1). */
export function createFcmSender(options: {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}): PhoneSender {
  const fetchImpl = options.fetchImpl ?? fetch;
  const access = googleAccess({
    clientEmail: options.clientEmail,
    privateKey: options.privateKey,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    fetchImpl,
    now: options.now ?? (() => new Date()),
  });
  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(options.projectId)}/messages:send`;
  return {
    async send(alert) {
      const { status, body } = await askStore('google', fetchImpl, url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${await access()}`,
        },
        body: JSON.stringify({
          message: {
            token: alert.token,
            notification: { title: alert.title, body: alert.body },
            data: tapData(alert),
            android: {
              priority: 'HIGH',
              ttl: `${ALERT_TTL_SECONDS}s`,
              // The channel the app made for this kind. Sent twice, the tag shows it once.
              notification: { channel_id: alert.kind, tag: alert.id },
            },
          },
        }),
      });
      if (status === 200) return 'sent';
      const refusal = refusalSchema.safeParse(body);
      const codes = refusal.success
        ? refusal.data.error.details.map((detail) => detail.errorCode)
        : [];
      if (
        codes.includes('UNREGISTERED') ||
        codes.includes('SENDER_ID_MISMATCH')
      )
        return 'gone';
      // 401 and 403 are TipMe's own key: once it is put right, the phone still wants its news.
      return [401, 403, 429].includes(status) || status >= 500
        ? 'retry'
        : 'refused';
    },
    close() {},
  };
}
