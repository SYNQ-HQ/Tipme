import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/**
 * The PIN; `no` when it wasn't them or they stopped it; `type` when they would rather type it, or have to for now
 * (Android's box says which); `gone` when there is none to read.
 */
export type FaceRead = { pin: string } | 'no' | 'type' | 'gone';
interface FacePin {
  /** `either`: an Android phone with both, which can't say which it would use. */
  kind: () => 'face' | 'touch' | 'either' | 'eyes' | null;
  ask: (reason: string) => Promise<boolean>;
  keep: (pin: string) => Promise<void>;
  /** `where`: a second line, which only Android's box has. */
  read: (
    reason: string,
    where?: string,
  ) => Promise<{ pin?: string | null; type?: string; gone?: string }>;
  forget: () => Promise<void>;
}
/** Null in the tests, and in an app built before it had one. */
const own = requireOptionalNativeModule<FacePin>('FacePin');

/** What this phone knows its person by, and the PIN it keeps behind that (modules/face-pin). */
export const face = {
  kind: () => own?.kind() ?? null,
  ask: async (reason: string) => (await own?.ask(reason)) ?? false,
  keep: async (pin: string) => own?.keep(pin),
  read: async (reason: string, where = ''): Promise<FaceRead> => {
    // A phone refuses more than its part was made to take.
    const asked = Platform.OS === 'ios' ? [] : [where];
    const read = await own?.read(reason, ...asked).catch(() => null);
    if (read?.pin) return { pin: read.pin };
    if (read?.type) return 'type';
    return !own || read?.gone ? 'gone' : 'no';
  },
  forget: async () => own?.forget(),
};
