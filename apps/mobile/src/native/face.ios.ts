import { requireOptionalNativeModule } from 'expo';

/** The PIN; `no` when it wasn't them or they stopped it; `gone` when there is none to read. */
export type FaceRead = { pin: string } | 'no' | 'gone';
interface FacePin {
  kind: () => 'face' | 'touch' | 'eyes' | null;
  ask: (reason: string) => Promise<boolean>;
  keep: (pin: string) => Promise<void>;
  read: (reason: string) => Promise<{ pin?: string | null; gone?: string }>;
  forget: () => Promise<void>;
}
/** Null in the tests, and in an app built before it had one. */
const own = requireOptionalNativeModule<FacePin>('FacePin');

/** What this phone knows its person by, and the PIN it keeps behind that (modules/face-pin). */
export const face = {
  kind: () => own?.kind() ?? null,
  ask: async (reason: string) => (await own?.ask(reason)) ?? false,
  keep: async (pin: string) => own?.keep(pin),
  read: async (reason: string): Promise<FaceRead> => {
    const read = await own?.read(reason).catch(() => null);
    if (read?.pin) return { pin: read.pin };
    return !own || read?.gone ? 'gone' : 'no';
  },
  forget: async () => own?.forget(),
};
