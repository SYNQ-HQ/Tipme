import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { apiUrl } from '@web/lib/session-client';
import { KEPT_IN, keepOnPhone } from '~/native/keep';
import { say } from '~/ui/toast';

// The website's own signed-in client, but for the two things a phone does differently.
export * from '@web/lib/session-client';

/** The name in "Where you're signed in". */
export const deviceLabel = (): string =>
  `TipMe app on ${Platform.OS === 'ios' ? (Platform.isPad ? 'iPad' : 'iPhone') : 'Android'}`;

const TYPES: Record<string, string> = {
  csv: 'text/csv',
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  json: 'application/json',
};
/**
 * A file the person owns, fetched as them. Android puts it in Downloads, as any app does; an iPhone hands it to
 * its share sheet, to keep or send.
 */
export async function apiDownload(
  path: string,
  filename: string,
): Promise<{ ok: boolean; status?: number; code?: string }> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), { credentials: 'include' });
  } catch {
    return { ok: false, status: 0, code: 'NETWORK' };
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string };
    } | null;
    return {
      ok: false,
      status: response.status,
      code: body?.error?.code ?? 'INTERNAL_ERROR',
    };
  }
  try {
    const file = new File(Paths.cache, filename);
    file.create({ overwrite: true });
    file.write(new Uint8Array(await response.arrayBuffer()));
    const type =
      TYPES[filename.split('.').at(-1)!] ?? 'application/octet-stream';
    const place = await keepOnPhone({ uri: file.uri, name: filename }, type);
    if (place) {
      file.delete();
      say(KEPT_IN[place]);
      return { ok: true };
    }
    try {
      await Sharing.shareAsync(file.uri, { dialogTitle: filename });
    } finally {
      // iOS says when the sheet closed; Android only that it opened, and another app may still be reading.
      if (Platform.OS === 'ios') file.delete();
    }
    return { ok: true };
  } catch {
    return { ok: false, status: 0, code: 'NETWORK' };
  }
}
