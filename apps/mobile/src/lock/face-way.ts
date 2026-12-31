import { Platform } from 'react-native';
import { face } from '~/native/face';
import { FACE_NAMES, faceIcon, startOf } from '~/withdraw/face-pin';

/** What the phone calls its own way in, now: it can be set up or taken away while TipMe is open. */
export function faceWay() {
  const kind = face.kind();
  const name = kind && FACE_NAMES[kind];
  return name ? { name, Name: startOf(name), icon: faceIcon(kind) } : null;
}

/** An iPhone's own habit. On Android nothing asks for a finger by itself (owner, 31 December). */
export const LOOKS_BY_ITSELF = Platform.OS === 'ios';
