import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { Alert, StyleSheet, type ViewStyle } from 'react-native';
import { PREVIEW_SHOW } from '@/app/studio-preview/preview-message';
import { say } from '~/ui/toast';
import { barButton } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import me from './made-up/data/me.json';
import { open } from './open';
import { offPad, onPad, turn } from './pad';
import { putBack, serve, watch } from './studio-server';

// Page and Design on an iPad (the board, batches 27 and 28): what people see is in sight, on a phone, beside what
// changes it.

/** What the app told the website's preview page; `mockGone`: there is no website to show it. */
const mockTold: string[] = [];
let mockGone = false;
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
      onError,
      injectedJavaScriptBeforeContentLoaded: first,
    }: {
      ref: React.Ref<object>;
      onMessage: (e: object) => void;
      onError: () => void;
      injectedJavaScriptBeforeContentLoaded: string;
    }) => {
      useImperativeHandle(ref, () => ({
        injectJavaScript: (script: string) => mockTold.push(script),
      }));
      useEffect(() => {
        mockTold.push(first);
        if (mockGone) return onError();
        const data = JSON.stringify({ type: 'tipme:studio-preview:ready' });
        onMessage({ nativeEvent: { url: PREVIEW_URL, data } });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- it says so once
      }, []);
      return null;
    },
  };
});
/** The last page it was told to show. */
const shown = () => mockTold.filter((one) => one.includes(PREVIEW_SHOW)).at(-1);

beforeEach(() => {
  localStorage.clear();
  mockTold.length = 0;
  mockGone = false;
});
afterEach(() => {
  offPad();
  putBack();
  say('');
  jest.restoreAllMocks();
});

const PAGE = '/dashboard/page';
const phone = () => screen.queryByTestId('page-phone');

describe('Page', () => {
  const server = stubServer();
  const ADA = me['/v1/me/profile'].data;

  test('has the page as people see it beside it, not the draft', async () => {
    onPad();
    await open(PAGE);
    await screen.findByTestId('page-tab');
    expect(await screen.findByLabelText('How your page looks')).toBeTruthy();
    // Published is Linen in its own colour; the draft is rose, and has her prices.
    await waitFor(() => expect(shown()).toContain('linen'));
    expect(shown()).not.toContain('rose');
    expect(shown()).not.toContain('Bridal trial');
    // It is in sight already: nothing in the bar opens it.
    expect(barButton('See your page')).toBeNull();
  });
  test('it stays while a part is changed, and has the change once that is kept', async () => {
    let now = ADA;
    server.answers['GET /v1/me/profile'] = () => json({ data: now });
    server.answers['PATCH /v1/me/profile'] = () => {
      now = { ...now, displayName: 'Ada O' };
      return json({ data: now });
    };
    onPad();
    await open(PAGE);
    await fireEvent.press(
      await within(await screen.findByTestId('page-tab')).findByRole('link', {
        name: 'Name and bio',
      }),
    );
    await screen.findByTestId('edit-about');
    expect(phone()).not.toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Name'), 'Ada O');
    await waitFor(() => expect(barButton('Save')?.off).toBe(false));
    await barButton('Save')!.press();
    await waitFor(() => expect(shown()).toContain('"displayName":"Ada O"'));
  });
  test('where Design is off, the page is the one everybody starts with', async () => {
    server.answers['GET /v1/me/studio'] = () => refused('NOT_FOUND', 404);
    onPad();
    await open(PAGE);
    await waitFor(() => expect(shown()).toContain('"style":"classic"'));
  });
  test('takes part of the room, less when the iPad stands up, and all of it in a narrow window', async () => {
    const left = () =>
      StyleSheet.flatten(
        screen.getByTestId('page-side').props.style as ViewStyle,
      )?.width;
    onPad();
    await open(PAGE);
    await screen.findByTestId('page-tab');
    // 1210 less the sidebar's 266.
    expect(left()).toBe(434);
    await turn(834, 1210);
    expect(left()).toBe(434);
    await turn(430);
    expect(phone()).toBeNull();
    expect(screen.getByTestId('page-tab')).toBeTruthy();
    expect(barButton('See your page')).not.toBeNull();
  });
  test('an iPhone has no second page beside it', async () => {
    await open(PAGE);
    await screen.findByTestId('page-tab');
    expect(phone()).toBeNull();
  });
});

const PARTS = 'choose What to change';
const UNDO = 'Undo: heading edited';
describe('Design', () => {
  const opened = async () => {
    await open(PAGE);
    await screen.findByTestId('page-tab');
    await act(async () => router.push('/dashboard/studio'));
    await screen.findByTestId(PARTS);
  };
  /** Another part of the page to change, on Apple's own control. */
  const part = (selectedSegmentIndex: number) =>
    fireEvent(screen.getByTestId(PARTS), 'change', {
      nativeEvent: { selectedSegmentIndex },
    });
  const pane = () => within(screen.getByTestId('design-pane'));

  test('has the page on a phone at the left, whole, and the choices at the right', async () => {
    onPad();
    await opened();
    expect(screen.getByTestId('studio-preview')).toBeTruthy();
    expect(pane().queryByTestId('studio-preview')).toBeNull();
    expect(pane().getByRole('radio', { name: /^Linen/ })).toBeTruthy();
    // A phone of it, at its own size: not the strip an iPhone has room for.
    expect(mockTold.join()).not.toContain('zoom');
    // The whole window: nothing of what it came from is around it.
    const covers = screen.container.queryAll(
      (one) =>
        (one.type as unknown) === 'RNSModalScreen' ||
        one.props.stackPresentation === 'fullScreenModal',
    );
    expect(covers.at(-1)?.props.stackPresentation).toBe('fullScreenModal');
  });
  test('a block is changed in the pane, with the page still in sight', async () => {
    const asked = watch();
    onPad();
    await opened();
    await part(2);
    await fireEvent.press(pane().getByRole('button', { name: /^Heading/ }));
    const words = await pane().findByDisplayValue('What I do');
    expect(
      screen.getByTestId('page:main', { includeHiddenElements: true }).props[
        'aria-hidden'
      ],
    ).toBe(false);
    expect(barButton('Publish')).not.toBeNull();
    await fireEvent.changeText(words, 'What I love');
    await waitFor(() => expect(barButton('Done')?.off).toBe(false));
    await barButton('Done')!.press();
    await waitFor(() => expect(shown()).toContain('What I love'));
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
  });
  test('Publish and Undo wait for a block that has something not kept', async () => {
    onPad();
    await opened();
    await part(2);
    await fireEvent.press(pane().getByRole('button', { name: /^Heading/ }));
    const words = await pane().findByDisplayValue('What I do');
    expect(barButton('Publish')?.off).toBe(false);
    await fireEvent.changeText(words, 'What I love');
    await waitFor(() => expect(barButton('Publish')?.off).toBe(true));
    await barButton('Done')!.press();
    // Kept: both are there again.
    await waitFor(() => expect(barButton('Publish')?.off).toBe(false));
    expect(barButton(UNDO)).not.toBeNull();
    await fireEvent.press(pane().getByRole('button', { name: /^Heading/ }));
    await pane().findByDisplayValue('What I love');
    expect(barButton(UNDO)).toBeNull();
  });
  test('a block that is open stays open when the window is made narrow', async () => {
    onPad();
    await opened();
    await part(2);
    await fireEvent.press(pane().getByRole('button', { name: /^Heading/ }));
    await pane().findByDisplayValue('What I do');
    await turn(430);
    expect(screen.queryByTestId('design-pane')).toBeNull();
    expect(screen.getByDisplayValue('What I do')).toBeTruthy();
  });
  test('published, it is what Page shows', async () => {
    const asks = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    onPad();
    await opened();
    await barButton('Publish')!.press();
    await waitFor(() =>
      expect(asks.mock.lastCall?.[0]).toBe('Publish your page?'),
    );
    await act(async () => asks.mock.lastCall?.[2]?.[1]?.onPress?.());
    await waitFor(() => expect(barButton('Publish')?.off).toBe(true));
    mockTold.length = 0;
    await barButton('Close')!.press();
    await waitFor(() => expect(screen).toHavePathname(PAGE));
    await waitFor(() => expect(shown()).toContain('Bridal trial'));
  });
  test('with no website to show it, the app draws the page itself, on the same phone', async () => {
    mockGone = true;
    serve((studio) => studio);
    onPad();
    await opened();
    expect(
      await screen.findAllByLabelText(
        'A simple preview. Try the full one again',
      ),
    ).not.toHaveLength(0);
    expect(screen.getAllByText('Bridal trial')).not.toHaveLength(0);
  });
});
