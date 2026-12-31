import { PRO_STORE_APP_ID, type PhonePlatform } from '@tipme/contracts';
import { z } from 'zod';
import { createApnsSender, type PhoneSender } from './apns.js';
import { createFcmSender } from './fcm.js';

/**
 * The keys phone notifications are sent with (docs/runbooks/phone-alerts.md). All optional: without a
 * company's key its phones are sent nothing. The two files are pasted as base64, so each is one line.
 */
export const pushSettingsShape = {
  APPLE_PUSH_TEAM_ID: z.string().optional(),
  APPLE_PUSH_KEY_ID: z.string().optional(),
  // The .p8 file.
  APPLE_PUSH_PRIVATE_KEY: z.string().optional(),
  // The Firebase service account's JSON file.
  GOOGLE_PUSH_SERVICE_ACCOUNT: z.string().optional(),
};
export type PushSettings = {
  [K in keyof typeof pushSettingsShape]?: string | undefined;
};
export type PhoneSenders = Record<PhonePlatform, PhoneSender | null>;

const decoded = (value: string) =>
  Buffer.from(value, 'base64').toString('utf8');

/** Throws naming the setting that is missing or unusable, never its value. */
export function phoneSenders(settings: PushSettings): PhoneSenders {
  const {
    APPLE_PUSH_TEAM_ID: teamId,
    APPLE_PUSH_KEY_ID: keyId,
    APPLE_PUSH_PRIVATE_KEY: appleKey,
    GOOGLE_PUSH_SERVICE_ACCOUNT: account,
  } = settings;
  let ios: PhoneSender | null = null;
  if (teamId || keyId || appleKey) {
    for (const [name, value] of [
      ['APPLE_PUSH_TEAM_ID', teamId],
      ['APPLE_PUSH_KEY_ID', keyId],
      ['APPLE_PUSH_PRIVATE_KEY', appleKey],
    ] as const)
      if (!value)
        throw new Error(`${name} is needed with the other Apple push settings`);
    try {
      ios = createApnsSender({
        teamId: teamId!,
        keyId: keyId!,
        privateKey: decoded(appleKey!),
        topic: PRO_STORE_APP_ID,
      });
    } catch {
      throw new Error('APPLE_PUSH_PRIVATE_KEY is not a base64 .p8 key');
    }
  }
  let android: PhoneSender | null = null;
  if (account)
    try {
      const file = z
        .object({
          project_id: z.string().min(1),
          client_email: z.string().min(1),
          private_key: z.string(),
        })
        .parse(JSON.parse(decoded(account)));
      android = createFcmSender({
        projectId: file.project_id,
        clientEmail: file.client_email,
        privateKey: file.private_key,
      });
    } catch {
      throw new Error(
        'GOOGLE_PUSH_SERVICE_ACCOUNT is not a base64 service account file',
      );
    }
  return { ios, android };
}
