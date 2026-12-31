import Constants from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { ComponentRef, RefObject } from 'react';
import { PixelRatio, Platform, Share, type View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { KEPT_IN, keepOnPhone, type Place } from '~/native/keep';

export type ViewHandle = ComponentRef<typeof View>;
export type Sent = 'shared' | 'closed' | 'saved' | Place | 'failed';
/** What to say once it is kept; nothing where the phone's own sheet has said it. */
export const keptWords = (how: Sent): string | null =>
  how === 'photos' || how === 'downloads'
    ? KEPT_IN[how]
    : how === 'saved'
      ? 'Saved'
      : null;
export const PICTURE_FAILED = 'We couldn’t make the picture. Please try again.';

/** The website's saved picture is 1,600 pixels a side, large enough to print. */
export const PICTURE_SIDE = 1600 / PixelRatio.get();

/**
 * iOS closes an app that lets someone pick "Save Image" without having said what it saves photos for. The
 * choice is left out until app.config.ts says it.
 */
const canKeepPhotos = Boolean(
  Constants.expoConfig?.ios?.infoPlist?.NSPhotoLibraryAddUsageDescription,
);

async function iosSheet(file: File, link?: string): Promise<Sent> {
  const done = await Share.share(
    { url: file.uri, ...(link ? { message: link } : {}) },
    canKeepPhotos
      ? {}
      : {
          excludedActivityTypes: ['com.apple.UIKit.activity.SaveToCameraRoll'],
        },
  );
  return done.action === Share.dismissedAction ? 'closed' : 'shared';
}

/**
 * Hands a file to another app, or keeps it: iOS keeps files through the same sheet (Save to Files), Android
 * puts it with the photos or in Downloads. Says where only when this app wrote the file itself.
 */
async function send(
  file: File,
  type: string,
  { save, link }: { save: boolean; link?: string },
): Promise<Sent> {
  if (Platform.OS === 'ios') return iosSheet(file, save ? undefined : link);
  if (!save) {
    await Sharing.shareAsync(file.uri, { mimeType: type });
    return 'shared';
  }
  const place = await keepOnPhone(file, type);
  if (place) return place;
  // Android 9 and before would have to let TipMe into all its files, so it asks for one folder.
  let folder: Directory;
  try {
    folder = await Directory.pickDirectoryAsync();
  } catch (error) {
    // No folder chosen.
    if ((error as { code?: string }).code === 'ERR_PICKER_CANCELLED')
      return 'closed';
    throw error;
  }
  await folder.createFile(file.name, type).write(await file.bytes());
  return 'saved';
}

/** Makes a PNG of a view and shares or saves it. Never throws. */
export async function sendPicture(
  view: RefObject<ViewHandle | null>,
  to: { file: string; save: boolean; link?: string },
): Promise<Sent> {
  try {
    const taken = await captureRef(view, {
      format: 'png',
      // The view is never on the screen, which is where iOS would otherwise look for it.
      useRenderInContext: true,
    });
    const file = new File(Paths.cache, to.file);
    await new File(taken).move(file, { overwrite: true });
    return await send(file, 'image/png', to);
  } catch {
    return 'failed';
  }
}

/** Saves a vector file. Never throws. */
export async function saveSvg(svg: string, name: string): Promise<Sent> {
  try {
    const file = new File(Paths.cache, name);
    await file.write(svg);
    return await send(file, 'image/svg+xml', { save: true });
  } catch {
    return 'failed';
  }
}
