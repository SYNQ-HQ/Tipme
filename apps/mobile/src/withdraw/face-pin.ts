import { useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { useAccount } from '@/components/account/account-context';
import { face, type FaceRead } from '~/native/face';

/**
 * Face ID, or Android's fingerprint, in the withdrawal PIN's place (ADR-0022). The server still asks for the PIN every time: the phone keeps
 * it behind the person's face and it is sent as if typed. Kept only once the server has taken it, because nothing
 * else says whether a PIN is right.
 */
const KEY = 'tipme.face-pin';
/** Inside a sentence. */
export const FACE_NAMES =
  Platform.OS === 'ios'
    ? ({
        face: 'Face ID',
        touch: 'Touch ID',
        // Never on an iPhone: Android's alone.
        either: 'Face ID or Touch ID',
        eyes: 'Optic ID',
      } as const)
    : ({
        face: 'Face Unlock',
        touch: 'your fingerprint',
        either: 'your fingerprint or face',
        eyes: 'your eyes',
      } as const);

export const startOf = (name: string): string =>
  `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
export const faceIcon = (kind: ReturnType<typeof face.kind>) =>
  kind === 'touch' || kind === 'either'
    ? ('touch' as const)
    : ('face' as const);

/** Whose it is, and whether the phone has their PIN now. No note: it isn't used. */
interface Note {
  who: string;
  kept: boolean;
}
const heard = new Set<() => void>();
const listen = (hear: () => void) => {
  heard.add(hear);
  return () => void heard.delete(hear);
};
const written = () => localStorage.getItem(KEY);
const write = (note: Note | null) => {
  if (note) localStorage.setItem(KEY, JSON.stringify(note));
  else localStorage.removeItem(KEY);
  heard.forEach((hear) => hear());
};

/** Signed out, or turned off: the phone keeps no PIN of theirs. */
export const forgetFace = (): void => {
  write(null);
  void face.forget().catch(() => undefined);
};

export function useFacePin() {
  const { account } = useAccount();
  const who = account?.handle ?? account?.userId ?? '';
  const [kind] = useState(face.kind);
  const text = useSyncExternalStore(listen, written);
  const note = text ? (JSON.parse(text) as Note) : null;
  const on = Boolean(kind && note && note.who === who);
  const name = kind && FACE_NAMES[kind];
  const keep = async (pin: string) => {
    const kept = await face.keep(pin).then(
      () => true,
      () => false,
    );
    write({ who, kept });
  };
  /** What was kept is no use any more; the next PIN that is right takes its place. */
  const lost = () => {
    write({ who, kept: false });
    return face.forget().catch(() => undefined);
  };
  return {
    /** What the phone calls it; null where there is none to use. */
    name,
    /** The same, where a sentence begins with it. */
    Name: name && startOf(name),
    icon: faceIcon(kind),
    on,
    /** It can stand in for the PIN now. */
    ready: on && note?.kept === true,
    /** They look once, so it is they who turn it on. With no PIN given, it waits for the next one that is right. */
    turnOn: async (pin?: string): Promise<boolean> => {
      const why =
        Platform.OS === 'ios'
          ? 'Use it in place of your PIN'
          : `Use ${name} to withdraw`;
      if (!(await face.ask(why))) return false;
      if (pin) await keep(pin);
      else await lost();
      return true;
    },
    turnOff: forgetFace,
    /** The server took this PIN. */
    took: async (pin: string) => {
      if (on) await keep(pin);
    },
    lost,
    /** `where` the money goes: Android's box says it under the reason. */
    read: async (reason: string, where?: string): Promise<FaceRead> => {
      const read = await face.read(reason, where);
      if (read === 'gone') await lost();
      return read;
    },
  };
}
export type FacePin = ReturnType<typeof useFacePin>;
