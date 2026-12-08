'use client';
import { useEffect, useState } from 'react';
import type { DeviceSignals, ReferralConfig } from '@tipme/contracts';
import { collectDeviceSignals } from './device-signals.ts';
import {
  loadReferralConfig,
  referralCallInit,
  type ReferralApi,
} from './referral-flow.ts';
import { apiFetch } from './session-client.ts';

/** `apiFetch` as the referral calls need it: cookie, CSRF header and exact origin come with it. */
export const referralApi: ReferralApi = (path, init) =>
  apiFetch(path, referralCallInit(init));

let config: Promise<ReferralConfig | null> | undefined;
let signals: Promise<DeviceSignals> | undefined;

/** One read of `GET /v1/referrals/config` per page load; null while referrals are off. */
export function getReferralConfig(): Promise<ReferralConfig | null> {
  config ??= loadReferralConfig(referralApi);
  return config;
}

/** The device signals, read once per page load and only ever after the config said to. */
export function getDeviceSignals(): Promise<DeviceSignals> {
  signals ??= collectDeviceSignals();
  return signals;
}

/** The referral switches; null until known and while referrals are off (no field, no signals). */
export function useReferralConfig(): ReferralConfig | null {
  const [value, setValue] = useState<ReferralConfig | null>(null);
  useEffect(() => {
    let live = true;
    void getReferralConfig().then((next) => {
      if (live) setValue(next);
    });
    return () => {
      live = false;
    };
  }, []);
  return value;
}
