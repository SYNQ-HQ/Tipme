'use client';
import { useEffect, useState } from 'react';
import type { DeviceSignals, ReferralConfig } from '@tipme/contracts';
import { collectDeviceSignals } from './device-signals.ts';
import {
  cachedReferralConfig,
  loadReferralConfig,
  referralCallInit,
  type ReferralApi,
} from './referral-flow.ts';
import { apiFetch } from './session-client.ts';

/** `apiFetch` as the referral calls need it: cookie, CSRF header and exact origin come with it. */
export const referralApi: ReferralApi = (path, init) =>
  apiFetch(path, referralCallInit(init));

let signals: Promise<DeviceSignals> | undefined;

/**
 * `GET /v1/referrals/config`, read once per page load when it answers; null while referrals are
 * off, and null (asked again next time) when the read failed.
 */
export const getReferralConfig: () => Promise<ReferralConfig | null> =
  cachedReferralConfig(() => loadReferralConfig(referralApi));

/** The device signals, read once per page load and only ever after the config said to. */
export function getDeviceSignals(): Promise<DeviceSignals> {
  signals ??= collectDeviceSignals();
  return signals;
}

/**
 * The referral switches with whether the answer is in: `ready` is false until the first read
 * settles, so a field can hold its place meanwhile; `config` is null once settled as off or failed.
 */
export function useReferralConfigState(): {
  config: ReferralConfig | null;
  ready: boolean;
} {
  const [state, setState] = useState<{
    config: ReferralConfig | null;
    ready: boolean;
  }>({ config: null, ready: false });
  useEffect(() => {
    let live = true;
    void getReferralConfig().then((config) => {
      if (live) setState({ config, ready: true });
    });
    return () => {
      live = false;
    };
  }, []);
  return state;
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
