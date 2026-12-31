import { requireOptionalNativeModule } from 'expo';

export type Place = 'photos' | 'downloads';

/** Android's alone (modules/phone-files): an iPhone keeps a file through its own share sheet. */
const own = requireOptionalNativeModule<{
  keep: (address: string, name: string, type: string) => Promise<Place | null>;
}>('PhoneFiles');

/**
 * Puts a file where people look for one, without asking where: a picture with their photos, anything else in
 * Downloads. Null: this phone can't (Android 9 and before), so it has to be asked.
 */
export const keepOnPhone = async (
  file: { uri: string; name: string },
  type: string,
): Promise<Place | null> =>
  (await own?.keep(file.uri, file.name, type)) ?? null;

export const KEPT_IN: Record<Place, string> = {
  photos: 'Saved to your photos',
  downloads: 'Saved to Downloads',
};
