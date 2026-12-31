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
  keep: (place: Place, word: string) => Promise<void>;
  /** `where`: a second line, which only Android's box has. */
  read: (
    place: Place,
    reason: string,
    where?: string,
  ) => Promise<{ pin?: string | null; type?: string; gone?: string }>;
  forget: (place: Place) => Promise<void>;
}
/** What is kept behind a face, each with a key of its own. */
type Place = 'withdrawal-pin' | 'app-lock';
/** Null in the tests, and in an app built before it had one. */
const own = requireOptionalNativeModule<FacePin>('FacePin');

const behind = (place: Place) => ({
  kind: () => own?.kind() ?? null,
  ask: async (reason: string) => (await own?.ask(reason)) ?? false,
  keep: async (word: string) => own?.keep(place, word),
  read: async (reason: string, where = ''): Promise<FaceRead> => {
    // A phone refuses more than its part was made to take.
    const asked = Platform.OS === 'ios' ? [] : [where];
    const read = await own?.read(place, reason, ...asked).catch(() => null);
    if (read?.pin) return { pin: read.pin };
    if (read?.type) return 'type';
    return !own || read?.gone ? 'gone' : 'no';
  },
  forget: async () => own?.forget(place),
});

/** What this phone knows its person by, and the withdrawal PIN it keeps behind that (modules/face-pin). */
export const face = behind('withdrawal-pin');
/** The same for opening TipMe: no PIN is behind it, only a word that says it was them. */
export const lockFace = behind('app-lock');
