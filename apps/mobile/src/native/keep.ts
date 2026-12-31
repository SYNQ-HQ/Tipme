import { requireOptionalNativeModule } from 'expo';

export type Place = 'downloads';

/** Android's alone (modules/phone-files): an iPhone keeps a file through its own share sheet. */
const own = requireOptionalNativeModule<{
  keep: (address: string, name: string, type: string) => Promise<Place | null>;
}>('PhoneFiles');

/**
 * Puts a file in Downloads, as any app's is: the phone lists it, says so in its notifications and opens it from
 * there. Null: this phone can't (Android 9 and before), so it has to be asked.
 */
export const keepOnPhone = async (
  file: { uri: string; name: string },
  type: string,
): Promise<Place | null> =>
  (await own?.keep(file.uri, file.name, type)) ?? null;

export const KEPT = 'Saved to Downloads';
