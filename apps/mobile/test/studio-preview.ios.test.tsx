import '~/native/boot';
import { waitFor } from '@testing-library/react-native';
import {
  PREVIEW_MARKS,
  PREVIEW_READY,
  PREVIEW_SHOW,
} from '@/app/studio-preview/preview-message';
import { startAt } from '~/ui/tiles';
import { open } from './open';
import { putBack, serve } from './studio-server';

/** What the app tells the website's preview page, once that says it is ready. */
const mockTold: string[] = [];
jest.mock('react-native-webview', () => {
  const { useEffect, useImperativeHandle } =
    jest.requireActual<typeof import('react')>('react');
  const { PREVIEW_URL } = jest.requireActual<
    typeof import('~/studio/preview-bridge')
  >('~/studio/preview-bridge');
  return {
    WebView: ({
      ref,
      onMessage,
    }: {
      ref: React.Ref<object>;
      onMessage: (e: object) => void;
    }) => {
      useImperativeHandle(ref, () => ({
        injectJavaScript: (script: string) => mockTold.push(script),
      }));
      useEffect(() => {
        const data = JSON.stringify({ type: 'tipme:studio-preview:ready' });
        onMessage({ nativeEvent: { url: PREVIEW_URL, data } });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- it says so once
      }, []);
      return null;
    },
  };
});
afterEach(putBack);

test('the preview gets the draft, and none of the website’s numbered marks', async () => {
  expect(PREVIEW_READY).toBe('tipme:studio-preview:ready');
  serve((studio) => studio);
  await open('/dashboard/studio');
  await waitFor(() => expect(mockTold.join()).toContain(PREVIEW_SHOW));
  expect(mockTold.join()).not.toContain(PREVIEW_MARKS);
});

test('a row opens with the chosen one in sight', () => {
  // 15 of them, 46 wide, in 402: the 12th is off the edge.
  expect(startAt(2, 15, 46, 402)).toBe(0);
  expect(startAt(-1, 15, 46, 402)).toBe(0);
  const x = startAt(11, 15, 46, 402);
  expect(11 * 46 - x).toBeGreaterThan(46);
  expect(11 * 46 - x).toBeLessThan(402 - 2 * 46);
  // Never past the end.
  expect(startAt(14, 15, 46, 402)).toBe(15 * 46 + 20 - 402);
});
