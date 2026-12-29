import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import {
  checkDesign,
  type MyStudio,
  type StudioDocument,
} from '@tipme/contracts';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { AccessibilityInfo, AppState } from 'react-native';
import { PICTURE_COVERS } from '@/lib/redesign-studio';
import { startOver } from './made-up';
import { open, wordsOn } from './open';

// There is no website in a test for the preview to show, so the app draws its own (preview.tsx).
jest.mock('react-native-webview', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    WebView: ({ onError }: { onError?: () => void }) => {
      useEffect(() => onError?.(), [onError]);
      return null;
    },
  };
});
const PATH = '/dashboard/studio';
const COVER = PICTURE_COVERS[0]!;
const answerMadeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = answerMadeUp;
  startOver();
});

const refusal = (status: number, code: string) =>
  new Response(JSON.stringify({ error: { code, message: 'No' } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
type Asked = {
  path: string;
  body: { draft?: StudioDocument; design?: string };
};
/** Every change the studio sends; `answer` may stand in for the server. */
function watch(
  answer: (call: string) => Promise<Response> | null = () => null,
): Asked[] {
  const asked: Asked[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname;
    const method = init?.method ?? 'GET';
    if (method !== 'GET' && path.startsWith('/v1/me/studio'))
      asked.push({
        path: `${method} ${path}`,
        body: JSON.parse((init?.body as string | undefined) ?? '{}') as object,
      });
    return answer(`${method} ${path}`) ?? answerMadeUp(input, init);
  }) as typeof fetch;
  return asked;
}
/** Adaeze's studio, changed before the app reads it. */
function serve(change: (studio: MyStudio) => MyStudio) {
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const response = await answerMadeUp(input, init);
    if (init?.method && init.method !== 'GET') return response;
    if (new URL(input).pathname !== '/v1/me/studio') return response;
    const { data } = (await response.json()) as { data: MyStudio };
    return new Response(JSON.stringify({ data: change(data) }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.press(button(name));
const radio = (name: string | RegExp) => screen.getByRole('radio', { name });
const pick = (name: string | RegExp) => fireEvent.press(radio(name));
const said = (words: string) =>
  waitFor(() => expect(wordsOn(screen)).toContain(words), { timeout: 3000 });
const opened = async (path = PATH) => {
  await open(path);
  await screen.findByRole('radio', { name: 'Look' });
};

test('the studio opens on the saved design, and says it is not published yet', async () => {
  await opened();
  expect(wordsOn(screen)).toContain('Design my page');
  expect(wordsOn(screen)).toContain('Saved. Not published yet');
  expect(wordsOn(screen)).toContain('A simple preview');
  expect(radio(/^Linen/)).toBeChecked();
  expect(radio('Rose')).toBeChecked();
  // The preview shows the draft, not the page as it is.
  expect(wordsOn(screen)).toContain('Bridal trial');
});

test('a new style is saved as a draft and undone, and nothing is published', async () => {
  const asked = watch();
  await opened();
  await pick(/^Journal/);
  expect(wordsOn(screen)).toContain('Saving…');
  await said('Saved. Not published yet');
  expect(asked.map((one) => one.path)).toEqual(['PUT /v1/me/studio/draft']);
  expect(asked[0]?.body.draft?.style).toBe('journal');
  await press(/^Undo/);
  expect(radio(/^Linen/)).toBeChecked();
  await said('Saved. Not published yet');
  expect(asked.at(-1)?.body.draft?.style).toBe('linen');
  expect(asked.some((one) => one.path.includes('publish'))).toBe(false);
});

test('publishing asks first, holds the sheet until the server answers, then says it is live', async () => {
  let answer = () => undefined as void;
  const held = new Promise<void>((done) => (answer = done));
  watch((call) =>
    call === 'POST /v1/me/studio/publish'
      ? held.then(() =>
          answerMadeUp('https://api.test/v1/me/studio/publish', {
            method: 'POST',
            body: '{}',
          }),
        )
      : null,
  );
  await opened();
  await press('Publish');
  expect(wordsOn(screen)).toContain('Publish your page?');
  expect(wordsOn(screen)).toMatch(/Look Linen, Rose, Light Cover .+ Blocks 5/);
  const sheet = screen.getByTestId('studio-publish');
  await fireEvent.press(within(sheet).getByRole('button', { name: 'Publish' }));
  await said('Putting it on your page…');
  await fireEvent.press(within(sheet).getByRole('button', { name: 'Close' }));
  expect(wordsOn(screen)).toContain('Putting it on your page…');
  expect(wordsOn(screen)).not.toContain('Your new look is live');
  await act(async () => answer());
  await waitFor(() => expect(screen.queryByText('Publishing')).toBeNull());
});

test('a publish the server refuses never says it worked', async () => {
  watch((call) =>
    call.endsWith('/publish')
      ? Promise.resolve(refusal(503, 'STUDIO_UNAVAILABLE'))
      : null,
  );
  await opened();
  await press('Publish');
  const sheet = screen.getByTestId('studio-publish');
  await fireEvent.press(within(sheet).getByRole('button', { name: 'Publish' }));
  await waitFor(() =>
    expect(within(sheet).getByRole('button', { name: 'Publish' })).toBeTruthy(),
  );
  expect(wordsOn(screen)).not.toContain('Your new look is live');
  expect(wordsOn(screen)).toMatch(/kept|try again/i);
});

test('publishing puts the draft on the page', async () => {
  await opened();
  await press('Publish');
  const sheet = screen.getByTestId('studio-publish');
  await fireEvent.press(within(sheet).getByRole('button', { name: 'Publish' }));
  await said('Your new look is live');
  await press('Close');
  await said('This is what people see now');
  expect(button('Publish')).toBeDisabled();
});

test('a design saved somewhere else stops every change until the latest is shown', async () => {
  let stale = true;
  const asked = watch((call) =>
    stale && call === 'PUT /v1/me/studio/draft'
      ? Promise.resolve(refusal(409, 'STUDIO_DRAFT_STALE'))
      : null,
  );
  await opened();
  await pick(/^Journal/);
  await said('This design changed in another tab');
  expect(button('Publish')).toBeDisabled();
  expect(screen.queryByRole('radio', { name: /^Clear/ })).toBeNull();
  stale = false;
  await press('Show the latest');
  await waitFor(() => expect(radio(/^Linen/)).toBeChecked());
  expect(wordsOn(screen)).not.toContain('This design changed in another tab');
  expect(asked).toHaveLength(1);
});

test('on Free a Pro style can be tried, says so, and is never saved', async () => {
  serve((studio) => ({
    ...studio,
    plan: 'free',
    draft: { ...studio.draft, accent: null, blocks: [] },
    published: null,
    context: { ...studio.context, plan: 'free' },
  }));
  await opened();
  const reading = globalThis.fetch;
  const sent: string[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') sent.push(input);
    return reading(input, init);
  }) as typeof fetch;
  await pick(/^Stage/);
  await said('Stage comes with Pro');
  expect(wordsOn(screen)).toContain('Trying a Pro style. Not saved');
  expect(screen.getByRole('link', { name: 'See Pro' })).toBeTruthy();
  await act(async () => jest.advanceTimersByTimeAsync(2000));
  expect(sent.filter((url) => url.includes('studio'))).toEqual([]);
});

test('going back with a change still unsaved saves it first', async () => {
  const asked = watch();
  await open('/dashboard/help');
  await act(async () => router.push(PATH));
  await screen.findByRole('radio', { name: 'Look' });
  await pick(/^Journal/);
  await act(async () => router.back());
  await waitFor(() => expect(screen.queryByText('Design my page')).toBeNull());
  expect(asked).toHaveLength(1);
  expect(asked[0]?.body.draft?.style).toBe('journal');
});

test('a change that can’t be saved keeps the person here until they choose', async () => {
  watch((call) =>
    call === 'PUT /v1/me/studio/draft'
      ? Promise.reject(new TypeError('Network request failed'))
      : null,
  );
  await open('/dashboard/help');
  await act(async () => router.push(PATH));
  await screen.findByRole('radio', { name: 'Look' });
  await pick(/^Journal/);
  await act(async () => router.back());
  await said('Your last change isn’t saved');
  await press('Keep editing');
  expect(radio(/^Journal/)).toBeChecked();
  await act(async () => router.back());
  await said('Your last change isn’t saved');
  await press('Leave anyway');
  await waitFor(() => expect(screen.queryByText('Design my page')).toBeNull());
});

test('sending the app to the back saves at once', async () => {
  const listen = jest.mocked(AppState.addEventListener);
  listen.mockClear();
  const asked = watch();
  await opened();
  await pick(/^Journal/);
  expect(asked).toHaveLength(0);
  const heard = listen.mock.calls.map(([, listener]) => listener);
  await act(async () => heard.forEach((one) => one('background')));
  expect(asked).toHaveLength(1);
});

test('blocks move by buttons, and an end says it is the end', async () => {
  const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  const asked = watch();
  await opened();
  await pick('Blocks');
  const ups = screen.getAllByRole('button', { name: /^Move .+ up$/ });
  expect(ups).toHaveLength(5);
  await fireEvent.press(ups[0]!);
  expect(spoken).toHaveBeenLastCalledWith('Already first.');
  await fireEvent.press(ups[4]!);
  expect(spoken).toHaveBeenLastCalledWith(expect.stringContaining('4 of 5'));
  await waitFor(() => expect(asked).toHaveLength(1), { timeout: 3000 });
  expect(asked[0]?.body.draft?.blocks.map((one) => one.id)).toEqual([
    'aboutme1',
    'aboutme2',
    'services',
    'kindword',
    'fairdate',
  ]);
  spoken.mockRestore();
});

test('a half-typed service is never dropped in silence', async () => {
  const asked = watch();
  await opened();
  await pick('Blocks');
  await press(/^Edit Services/);
  const sheet = within(screen.getByTestId('studio-block-sheet'));
  const names = sheet.getAllByLabelText('Name');
  await fireEvent.changeText(names.at(-1)!, 'Trial run');
  await press('Save');
  expect(wordsOn(screen)).toContain(
    'Finish or clear the service you started first.',
  );
  expect(asked).toHaveLength(0);
  await fireEvent.changeText(
    sheet.getAllByLabelText('Price in naira').at(-1)!,
    '20000',
  );
  await press('Add the service');
  await press('Save');
  await waitFor(() => expect(asked).toHaveLength(1), { timeout: 3000 });
  const services = asked[0]?.body.draft?.blocks.find(
    (one) => one.kind === 'services',
  );
  expect(services).toMatchObject({
    items: [{}, {}, { name: 'Trial run', priceMinor: '2000000' }],
  });
});

test('setup’s template asks before it changes a page that has a design', async () => {
  const asked = watch();
  await opened(`${PATH}?template=musician`);
  await said('Not now');
  expect(asked).toHaveLength(0);
  await press('Not now');
  expect(radio(/^Linen/)).toBeChecked();
});

test('a form open when the design changed elsewhere closes, so an old copy is never kept over it', async () => {
  watch((call) =>
    call === 'PUT /v1/me/studio/draft'
      ? Promise.resolve(refusal(409, 'STUDIO_DRAFT_STALE'))
      : null,
  );
  await opened();
  await pick(/^Journal/);
  await pick('Blocks');
  await press(/^Edit Quote/);
  expect(screen.getByLabelText('Quote')).toBeTruthy();
  await said('This design changed in another tab');
  await waitFor(() =>
    expect(screen.queryByTestId('studio-block-sheet')).toBeNull(),
  );
});

test('a block is added once its words are there, and Undo takes it off', async () => {
  const asked = watch();
  await opened();
  await pick('Blocks');
  await press('Add a block');
  await press(/^Quote/);
  await press('Add to my page');
  expect(asked).toHaveLength(0);
  await fireEvent.changeText(screen.getByLabelText('Quote'), 'Best in Yaba.');
  await press('Add to my page');
  await waitFor(() => expect(asked).toHaveLength(1), { timeout: 3000 });
  expect(asked[0]?.body.draft?.blocks.at(-1)).toMatchObject({
    kind: 'quote',
    text: 'Best in Yaba.',
  });
  await press(/^Undo/);
  await waitFor(() => expect(asked).toHaveLength(2), { timeout: 3000 });
  expect(asked[1]?.body.draft?.blocks).toHaveLength(5);
});

test('what the check finds is counted and stops Publish until it is fixed', async () => {
  serve((studio) => {
    const draft: StudioDocument = {
      ...studio.draft,
      blocks: [
        { id: 'emptyone', kind: 'text', variant: 'heading', text: '' },
        ...studio.draft.blocks,
      ],
    };
    return { ...studio, draft, check: checkDesign(draft, studio.context) };
  });
  await opened();
  await pick('Check, 1 to fix');
  expect(wordsOn(screen)).toContain('1 to fix before you publish');
  await press('Publish');
  expect(wordsOn(screen)).toContain('Fix this before you publish');
  expect(wordsOn(screen)).not.toContain('Publish your page?');
  const sheet = within(screen.getByTestId('studio-publish'));
  await fireEvent.press(
    sheet.getByRole('button', { name: 'Remove the block' }),
  );
  // Fixed: now it can be asked.
  expect(wordsOn(screen)).toContain('Publish your page?');
});

test('a cover of TipMe’s waits for Publish as a draft', async () => {
  const asked = watch();
  await opened();
  await pick('Cover');
  await pick('TipMe picks');
  await pick(COVER.name);
  await waitFor(() => expect(asked).toHaveLength(1), { timeout: 3000 });
  expect(asked[0]?.path).toBe('PUT /v1/me/studio/cover-design');
  expect(asked[0]?.body).toMatchObject({ design: COVER.id });
  expect(asked.some((one) => one.path.includes('publish'))).toBe(false);
});

test('a fix that needs words opens the block at them, after the publish sheet has gone', async () => {
  serve((studio) => {
    const draft: StudioDocument = {
      ...studio.draft,
      blocks: [
        { id: 'mypicture', kind: 'photo', imageId: 'aaaa1111', alt: '' },
      ],
    };
    const context = {
      ...studio.context,
      images: { aaaa1111: { width: 1200, height: 900, bytes: 90000 } },
    };
    return { ...studio, draft, context, check: checkDesign(draft, context) };
  });
  await opened();
  await press('Publish');
  await press('Add a description');
  await screen.findByTestId('studio-block-sheet');
  await waitFor(() =>
    expect(screen.queryByTestId('studio-publish')).toBeNull(),
  );
  expect(screen.getByLabelText('Description')).toBeTruthy();
  expect(radio(/^Blocks/)).toBeChecked();
});

test('coming back to the studio reads the design again', async () => {
  await opened();
  let reads = 0;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (new URL(input).pathname === '/v1/me/studio') reads += 1;
    return answerMadeUp(input, init);
  }) as typeof fetch;
  await act(async () => router.push('/dashboard/help'));
  expect(reads).toBe(0);
  await act(async () => router.back());
  await screen.findByRole('radio', { name: 'Look' });
  expect(reads).toBe(1);
});

test('with the studio switched off, the page stays as it is and says so', async () => {
  globalThis.fetch = (async (input: string, init?: RequestInit) =>
    new URL(input).pathname === '/v1/me/studio'
      ? refusal(404, 'NOT_FOUND')
      : answerMadeUp(input, init)) as typeof fetch;
  await open(PATH);
  await said('This isn’t open yet');
  expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
});
