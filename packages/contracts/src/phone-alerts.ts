import { z } from 'zod';

/**
 * Notifications on the phone itself, from the phone app (ADR-0020). The choices are the phone's, not the
 * account's: they go with the phone, and the website has none.
 */
export const PHONE_PLATFORMS = ['ios', 'android'] as const;
export type PhonePlatform = (typeof PHONE_PLATFORMS)[number];

/** A tip arrived; a withdrawal landed or failed; something about the account stops tips or withdrawals. */
export const PHONE_ALERT_KINDS = ['tips', 'withdrawals', 'account'] as const;
export type PhoneAlertKind = (typeof PHONE_ALERT_KINDS)[number];

/** `details`: names and amounts may show on the lock screen. Off until the person turns it on. */
export type PhoneAlertChoices = Record<PhoneAlertKind | 'details', boolean>;

/** `PUT /v1/me/phone-alerts`: this phone. A choice left out keeps what it was. */
export const phoneAlertsRequestSchema = z
  .object({
    platform: z.enum(PHONE_PLATFORMS),
    /** The address Apple or Google gave the phone: a secret of this phone's, never shown or logged. */
    token: z
      .string()
      .min(16)
      .max(1000)
      .regex(/^[\w:.-]+$/),
    tips: z.boolean().optional(),
    withdrawals: z.boolean().optional(),
    account: z.boolean().optional(),
    details: z.boolean().optional(),
  })
  .strict();
export type PhoneAlertsRequest = z.infer<typeof phoneAlertsRequestSchema>;

export interface MyPhoneAlerts {
  /** False while TipMe sends none: the app then neither asks nor shows the choices. */
  available: boolean;
  /** This phone's choices; null until it is turned on here. */
  phone: PhoneAlertChoices | null;
}

/** What a tap needs, sent beside the words. The app opens it only if it is one of its own screens. */
export interface PhoneAlertData {
  kind: PhoneAlertKind;
  href: string;
}
