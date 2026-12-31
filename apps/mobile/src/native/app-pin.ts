import { requireOptionalNativeModule } from 'expo';

interface AppPin {
  mark: (pin: string, make: boolean) => Promise<string | null>;
  forget: () => Promise<void>;
  hide: (on: boolean) => Promise<void>;
  clock?: (dark: boolean) => Promise<void>;
}
/** Null in the tests, and in an app built before it had one. */
const own = requireOptionalNativeModule<AppPin>('AppPin');

/** The app PIN's mark, made with a key that never leaves this phone (modules/face-pin, ADR-0025). */
export const appPin = {
  there: (): boolean => own !== null,
  /** The same PIN always has the same mark here. `make`: a first PIN, so a key too. Null: there is no key. */
  mark: async (pin: string, make: boolean): Promise<string | null> =>
    (await own?.mark(pin, make)) ?? null,
  forget: async () => own?.forget(),
  /** Whether the list of open apps shows a picture of what they had open. */
  hide: async (on: boolean) => own?.hide(on),
  /** Android: the clock over the window in front. An app built before it could leaves it as it opened. */
  clock: async (dark: boolean) => own?.clock?.(dark),
};
