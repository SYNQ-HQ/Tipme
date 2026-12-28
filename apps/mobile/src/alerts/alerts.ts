import { useSyncExternalStore } from 'react';
import type { MyPhoneAlerts, PhoneAlertChoices } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
import { demoOn } from '~/demo/mode';
import { demoPhone } from '~/demo/phone';
import { phone as thisPhone, PLATFORM, type May, type Phone } from './phone';

/**
 * Notifications on this phone (ADR-0020). Our server keeps the choices, with this visit: signing out ends
 * them. The phone keeps its own permission, which can change while the app is away.
 */
const phone = (): Phone => (demoOn() ? demoPhone : thisPhone);

type Choice = keyof PhoneAlertChoices;
interface Here {
  mine: MyPhoneAlerts | null;
  may: May | null;
  /** What is being changed now. */
  busy: 'all' | Choice | null;
}
const NOTHING: Here = { mine: null, may: null, busy: null };
let now = NOTHING;
/** One person's visit: an answer to the last one's question is dropped. */
let visit = 0;
/** The address our server was last told in this visit. */
let told: string | null = null;
const listeners = new Set<() => void>();
const set = (next: Partial<Here>) => {
  now = { ...now, ...next };
  listeners.forEach((listener) => listener());
};
export const useAlertsHere = (): Here =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => now,
  );

async function tellServer(
  token: string,
  choices: Partial<PhoneAlertChoices> = {},
): Promise<boolean> {
  const at = visit;
  const result = await apiFetch<MyPhoneAlerts>('/v1/me/phone-alerts', {
    method: 'PUT',
    body: { platform: PLATFORM, token, ...choices },
  });
  if (at !== visit || !result.ok) return false;
  told = token;
  set({ mine: result.data });
  return true;
}

/** On, and the phone lets it: our server has this phone's address of today. */
async function keepAddress(address?: string): Promise<void> {
  if (!now.mine?.available || !now.mine.phone || now.may !== 'yes') return;
  const token = address ?? (await phone().address());
  if (token !== told) await tellServer(token);
}

/** What is on here, read at each opening and each return to the app. */
export async function look(): Promise<void> {
  const at = visit;
  try {
    const [read, may] = await Promise.all([
      apiFetch<MyPhoneAlerts>('/v1/me/phone-alerts'),
      phone().may(),
    ]);
    if (at !== visit || now.busy) return;
    set({ may, ...(read.ok ? { mine: read.data } : {}) });
    await keepAddress();
  } catch {
    // The phone or the network didn't answer: the next return to the app asks again.
  }
}

/** Runs one change at a time. False when it wasn't made. */
async function change(
  what: Exclude<Here['busy'], null>,
  run: () => Promise<boolean>,
): Promise<boolean> {
  if (now.busy) return true;
  const at = visit;
  set({ busy: what });
  const done = await run().catch(() => false);
  if (at === visit) set({ busy: null });
  return done;
}

/** Asks the phone if it must, then tells our server. `refused`: the person said no to the phone. */
export async function turnOn(): Promise<'on' | 'refused' | 'failed'> {
  const at = visit;
  const done = await change('all', async () => {
    const may = await phone().ask();
    if (at !== visit) return false;
    set({ may });
    return may !== 'yes' || (await tellServer(await phone().address()));
  });
  return !done ? 'failed' : now.may === 'yes' ? 'on' : 'refused';
}
export const choose = (what: Choice, on: boolean): Promise<boolean> =>
  change(what, async () =>
    tellServer(told ?? (await phone().address()), { [what]: on }),
  );
export const turnOff = (): Promise<boolean> =>
  change('all', async () => {
    const at = visit;
    const result = await apiFetch('/v1/me/phone-alerts', { method: 'DELETE' });
    if (!result.ok || at !== visit) return false;
    told = null;
    set({ mine: { available: true, phone: null } });
    return true;
  });

/** Hears the phone for as long as this person is signed in, and forgets their choices after. */
export function listen(): () => void {
  const stop = phone().moved(
    (address) => void keepAddress(address).catch(() => undefined),
  );
  return () => {
    stop();
    visit += 1;
    told = null;
    set(NOTHING);
  };
}

export const REFUSED =
  'You can turn them on later in your phone’s settings, under TipMe.';
export const FAILED = 'We couldn’t turn on notifications. Please try again.';

/** They said "Not now", or turned it off: Home doesn't offer it to them again on this phone. */
const LATER_KEY = 'tipme:phone-alerts-later';
export const offeredBefore = (handle: string): boolean =>
  localStorage.getItem(LATER_KEY) === handle;
export const offerNoMore = (handle: string): void =>
  localStorage.setItem(LATER_KEY, handle);
