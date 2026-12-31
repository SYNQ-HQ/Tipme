import '~/native/boot';
import { AccessibilityInfo } from 'react-native';
import * as Sharing from 'expo-sharing';
import { apiDownload } from '@/lib/session-client';
import { stubServer } from './growing-server';

// A download on Android goes to Downloads, as any app's does: no list of apps, and no folder to choose.
const mockKeep = jest.fn();
const mockGone = jest.fn();
jest.mock('expo', () => {
  const real = jest.requireActual<typeof import('expo')>('expo');
  return {
    ...real,
    requireOptionalNativeModule: (name: string) =>
      name === 'PhoneFiles'
        ? { keep: (...asked: unknown[]) => mockKeep(...asked) }
        : real.requireOptionalNativeModule(name),
  };
});
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => {}) }));
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  File: class {
    uri: string;
    constructor(at: string, name: string) {
      this.uri = `${at}/${name}`;
    }
    create() {}
    write() {}
    delete() {
      mockGone(this.uri);
    }
  },
}));
const server = stubServer();
const CSV = '/v1/me/exports/tips.csv';
const said = jest.mocked(AccessibilityInfo.announceForAccessibility);
beforeEach(() => {
  mockKeep.mockReset();
  mockGone.mockReset();
  said.mockClear();
  jest.mocked(Sharing.shareAsync).mockClear();
  server.answers[`GET ${CSV}`] = () => new Response('date,name');
});

test('it goes to Downloads, says so, and leaves no copy inside the app', async () => {
  mockKeep.mockResolvedValue('downloads');
  expect(await apiDownload(CSV, 'tipme-tips.csv')).toEqual({ ok: true });
  expect(mockKeep).toHaveBeenCalledWith(
    'file:///cache/tipme-tips.csv',
    'tipme-tips.csv',
    'text/csv',
  );
  expect(said).toHaveBeenCalledWith('Saved to Downloads');
  expect(mockGone).toHaveBeenCalledWith('file:///cache/tipme-tips.csv');
  expect(Sharing.shareAsync).not.toHaveBeenCalled();
});
test('a phone that can’t be given one without asking shares it instead', async () => {
  mockKeep.mockResolvedValue(null);
  expect(await apiDownload(CSV, 'tipme-tips.csv')).toEqual({ ok: true });
  expect(Sharing.shareAsync).toHaveBeenCalledTimes(1);
  expect(said).not.toHaveBeenCalled();
});
test('a phone with no room left says it didn’t work', async () => {
  mockKeep.mockRejectedValue(new Error('no space'));
  expect(await apiDownload(CSV, 'tipme-tips.csv')).toMatchObject({ ok: false });
  expect(said).not.toHaveBeenCalled();
});
