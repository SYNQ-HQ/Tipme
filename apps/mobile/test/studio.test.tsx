import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { checkDesign, type StudioDocument } from '@tipme/contracts';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { AppState, type AlertButton } from 'react-native';
import { PICTURE_COVERS } from '@/lib/redesign-studio';
import { barButton } from './bar-menu';
import { flip, open, wordsOn } from './open';
import { goBack } from './steps';
import { pullChoice } from './pull';
import { followHref } from '~/native/links';
import { say } from '~/ui/toast';
import { putBack, refusal, serve, watch } from './studio-server';
import { Ask } from '~/ui/ask';
import { pickDate } from './typed-search';

/** Design on the iPhone (the board, batch 24): one sheet, the page above, what changes it below. */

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
let alerts: jest.SpyInstance;
beforeEach(() => {
  localStorage.clear();
  alerts = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
});
afterEach(() => {
  alerts.mockRestore();
  putBack();
  say(''); // a line outlives its screen
});

const radio = (name: string | RegExp) => screen.getByRole('radio', { name });
const pick = (name: string | RegExp) => fireEvent.press(radio(name));
/** The page of the sheet on top. */
const top = () =>
  screen.getAllByTestId(/^page:/, { includeHiddenElements: true }).at(-1)!;
const on = () => within(top());
const words = () => wordsOn(screen).replace(/ +/g, ' ');
const said = (what: string) =>
  waitFor(() => expect(words()).toContain(what), { timeout: 3000 });
const asked = (title: string) =>
  waitFor(() => expect(alerts.mock.lastCall?.[0]).toBe(title), {
    timeout: 5000,
  });
const answer = (label: string) =>
  act(async () => {
    const buttons = alerts.mock.lastCall?.[2] as AlertButton[];
    const own = buttons.find((one) => one.text === label);
    if (!own) throw new Error(`No “${label}” in the question`);
    own.onPress?.();
  });
const bar = async (name: string) => {
  await waitFor(() => expect(barButton(name)?.off).toBe(false));
  await barButton(name)!.press();
};
const opened = async (path = PATH) => {
  await open(path);
  await screen.findByRole('radio', { name: 'Style' });
};
/** From Page, so there is somewhere to go back to. */
const openedOver = async () => {
  await open('/dashboard/page');
  await act(async () => router.push(PATH));
  await screen.findByRole('radio', { name: 'Style' });
};
const gone = () =>
  waitFor(() =>
    expect(screen.queryByRole('radio', { name: 'Style' })).toBeNull(),
  );
const row = (name: RegExp) => on().getByRole('button', { name });
const block = async (name: RegExp) => {
  await pick('Blocks');
  await fireEvent.press(row(name));
};
const broken = (...blocks: StudioDocument['blocks']) =>
  serve((studio) => {
    const draft: StudioDocument = { ...studio.draft, blocks };
    const context = {
      ...studio.context,
      images: { aaaa1111: { width: 1200, height: 900, bytes: 90000 } },
    };
    return { ...studio, draft, context, check: checkDesign(draft, context) };
  });

test('Design opens on what was saved, with Publish waiting', async () => {
  await opened();
  expect(words()).toContain('Design');
  expect(radio(/^Linen/)).toBeChecked();
  expect(radio('Rose')).toBeChecked();
  expect(barButton('Publish')?.off).toBe(false);
  expect(barButton('Undo')).toBeNull();
  // The preview shows the draft, not the page as it is.
  expect(words()).toContain('Bridal trial');
});

test('a style is saved as a draft, undone from the bar, and nothing is published', async () => {
  const sent = watch();
  await opened();
  await pick(/^Journal/);
  await waitFor(() => expect(sent).toHaveLength(1), { timeout: 3000 });
  expect(sent[0]?.path).toBe('PUT /v1/me/studio/draft');
  expect(sent[0]?.body.draft?.style).toBe('journal');
  await bar('Undo: style changed to Journal');
  expect(radio(/^Linen/)).toBeChecked();
  await waitFor(() => expect(sent.at(-1)?.body.draft?.style).toBe('linen'), {
    timeout: 3000,
  });
  expect(sent.some((one) => one.path.includes('publish'))).toBe(false);
});

test('Publish asks, waits for the server, and only then says it is live', async () => {
  let let_ = () => undefined as void;
  const held = new Promise<void>((done) => (let_ = done));
  const sent = watch((call, pass) =>
    call === 'POST /v1/me/studio/publish' ? held.then(pass) : null,
  );
  await opened();
  await bar('Publish');
  await asked('Publish your page?');
  await answer('Not yet');
  expect(sent).toHaveLength(0);
  await bar('Publish');
  await answer('Publish');
  await waitFor(() => expect(sent.at(-1)?.path).toMatch(/publish$/));
  // On its way: not twice, and not away from it.
  expect(barButton('Publish')?.off).toBe(true);
  expect(barButton('Close')).toBeNull();
  expect(words()).not.toContain('Your new look is live');
  await act(async () => let_());
  await said('Your new look is live');
  expect(barButton('Publish')?.off).toBe(true);
  expect(barButton('Close')).toBeTruthy();
});

test('a publish the server refuses says so, and never that it worked', async () => {
  watch((call) =>
    call.endsWith('/publish')
      ? Promise.resolve(refusal(503, 'STUDIO_UNAVAILABLE'))
      : null,
  );
  await opened();
  await bar('Publish');
  await answer('Publish');
  await asked('That wasn’t published');
  expect(alerts.mock.lastCall?.[1]).toMatch(/kept|try again/i);
  expect(words()).not.toContain('Your new look is live');
  expect(barButton('Publish')?.off).toBe(false);
});

test('a design saved somewhere else stops every change until the latest is shown', async () => {
  let stale = true;
  const sent = watch((call) =>
    stale && call === 'PUT /v1/me/studio/draft'
      ? Promise.resolve(refusal(409, 'STUDIO_DRAFT_STALE'))
      : null,
  );
  await opened();
  await pick(/^Journal/);
  await said('This design changed somewhere else');
  expect(barButton('Publish')?.off).toBe(true);
  expect(screen.queryByRole('radio', { name: /^Clear/ })).toBeNull();
  stale = false;
  await fireEvent.press(on().getByRole('button', { name: 'Show the latest' }));
  await waitFor(() => expect(radio(/^Linen/)).toBeChecked());
  expect(sent).toHaveLength(1);
});

test('a change that can’t be saved says so, with one way to try again', async () => {
  let down = true;
  const sent = watch((call) =>
    down && call === 'PUT /v1/me/studio/draft'
      ? Promise.reject(new TypeError('Network request failed'))
      : null,
  );
  await opened();
  await pick(/^Journal/);
  await said('That isn’t saved');
  down = false;
  await fireEvent.press(on().getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(words()).not.toContain('That isn’t saved'));
  expect(sent.length).toBeGreaterThan(1);
});

const onFree = () =>
  serve((studio) => ({
    ...studio,
    plan: 'free',
    draft: { ...studio.draft, accent: null, blocks: [] },
    published: null,
    context: { ...studio.context, plan: 'free' },
  }));

test('on Free a Pro style can be tried, offers Pro, and is never saved', async () => {
  onFree();
  const sent = watch();
  await opened();
  await pick(/^Stage/);
  await waitFor(() => expect(barButton('Get Pro')).toBeTruthy());
  expect(barButton('Publish')).toBeNull();
  expect(words()).toContain(
    'Stage comes with Pro. You can look, but it won’t be saved.',
  );
  await act(async () => jest.advanceTimersByTimeAsync(2000));
  expect(sent).toEqual([]);
  await bar('Get Pro');
  await waitFor(() => expect(screen).toHavePathname('/dashboard/pro'));
});

test('closing with changes nobody sees yet asks, and keeping them just closes', async () => {
  const sent = watch();
  await openedOver();
  await bar('Close');
  await asked('Keep these changes?');
  await answer('Keep');
  await gone();
  expect(sent).toEqual([]);
});

test('under another page, a link that closes it keeps the changes and asks nothing', async () => {
  const sent = watch();
  await openedOver();
  await act(async () => followHref(router, '/dashboard/giving'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/giving'));
  await act(async () => followHref(router, '/dashboard/developers'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/developers'));
  expect(alerts).not.toHaveBeenCalled();
  expect(sent).toEqual([]);
});

test('discarding goes back to the page as it is, once the server has done it', async () => {
  const sent = watch();
  await openedOver();
  await bar('Close');
  await asked('Keep these changes?');
  await answer('Discard');
  await gone();
  expect(sent.map((one) => one.path)).toEqual(['DELETE /v1/me/studio/draft']);
});

test('a discard that didn’t happen says so and stays', async () => {
  watch((call) =>
    call === 'DELETE /v1/me/studio/draft'
      ? Promise.resolve(refusal(500, 'INTERNAL_ERROR'))
      : null,
  );
  await openedOver();
  await bar('Close');
  await asked('Keep these changes?');
  await answer('Discard');
  await asked('Your changes weren’t discarded');
  expect(radio(/^Linen/)).toBeChecked();
});

test('with nothing changed, closing asks nothing', async () => {
  serve((studio) => ({ ...studio, draft: studio.published ?? studio.draft }));
  await openedOver();
  await bar('Close');
  await gone();
  expect(alerts).not.toHaveBeenCalled();
});

test('closing right after a change saves it before asking', async () => {
  const sent = watch();
  await openedOver();
  await pick(/^Journal/);
  await bar('Close');
  await asked('Keep these changes?');
  expect(sent).toHaveLength(1);
  expect(sent[0]?.body.draft?.style).toBe('journal');
  await answer('Keep');
  await gone();
});

test('a change that can’t be saved keeps the person here until they choose', async () => {
  watch((call) =>
    call === 'PUT /v1/me/studio/draft'
      ? Promise.reject(new TypeError('Network request failed'))
      : null,
  );
  await openedOver();
  await pick(/^Journal/);
  await bar('Close');
  await asked('Your last change isn’t saved');
  await answer('Keep editing');
  expect(radio(/^Journal/)).toBeChecked();
  alerts.mockClear();
  await bar('Close');
  await asked('Your last change isn’t saved');
  await answer('Leave anyway');
  await gone();
});

test('sending the app to the back saves at once', async () => {
  const listen = jest.mocked(AppState.addEventListener);
  listen.mockClear();
  const sent = watch();
  await opened();
  await pick(/^Journal/);
  expect(sent).toHaveLength(0);
  const heard = listen.mock.calls.map(([, listener]) => listener);
  await act(async () => heard.forEach((one) => one('background')));
  expect(sent).toHaveLength(1);
});

test('light or dark and the colour change the draft', async () => {
  const sent = watch();
  await opened();
  await pick('Dark');
  await pick('Pine');
  await waitFor(
    () =>
      expect(sent.at(-1)?.body.draft).toMatchObject({
        mode: 'dark',
        accent: 'pine',
      }),
    { timeout: 3000 },
  );
});

test('blocks change places, said for someone who can’t drag', async () => {
  const sent = watch();
  await opened();
  await pick('Blocks');
  const actions = (name: RegExp) =>
    (row(name).props.accessibilityActions as { name: string }[]).map(
      (one) => one.name,
    );
  expect(actions(/^Quote/)).toEqual(['up']);
  await fireEvent(row(/^Quote/), 'accessibilityAction', {
    nativeEvent: { actionName: 'up' },
  });
  await waitFor(() => expect(sent).toHaveLength(1), { timeout: 3000 });
  expect(sent[0]?.body.draft?.blocks.map((one) => one.id)).toEqual([
    'aboutme1',
    'aboutme2',
    'services',
    'kindword',
    'fairdate',
  ]);
});

test('a block has its own page: the tick keeps it, back without the tick asks', async () => {
  const sent = watch();
  await opened();
  await block(/^Quote/);
  expect(barButton('Done')?.off).toBe(true);
  await fireEvent.changeText(on().getByLabelText('Quote'), 'Best in Yaba.');
  await goBack();
  await asked('Discard changes?');
  await answer('Keep editing');
  expect(on().getByLabelText('Quote')).toHaveDisplayValue('Best in Yaba.');
  await bar('Done');
  await screen.findByRole('radio', { name: 'Blocks' });
  await waitFor(() => expect(sent).toHaveLength(1), { timeout: 3000 });
  expect(sent[0]?.body.draft?.blocks.at(-1)).toMatchObject({
    kind: 'quote',
    text: 'Best in Yaba.',
  });
});

test('text turns from a paragraph into a heading', async () => {
  const sent = watch();
  await opened();
  await block(/^Heading/);
  expect(on().getByRole('radio', { name: 'Heading' })).toBeChecked();
  await fireEvent.press(on().getByRole('radio', { name: 'Paragraph' }));
  await bar('Done');
  await waitFor(() => expect(sent).toHaveLength(1), { timeout: 3000 });
  expect(sent[0]?.body.draft?.blocks[0]).toMatchObject({
    variant: 'paragraph',
  });
});

test('a block is added from the menu once its words are there', async () => {
  const sent = watch();
  await opened();
  await pick('Blocks');
  expect(pullChoice('Quote')?.all).toEqual([
    'Text',
    'Photo',
    'Gallery',
    'Video',
    'Services',
    'Events',
    'Quote',
  ]);
  await pullChoice('Quote')!.press();
  await waitFor(() => expect(on().getByLabelText('Quote')).toBeTruthy());
  expect(barButton('Done')?.off).toBe(true);
  expect(on().queryByRole('button', { name: 'Remove block' })).toBeNull();
  await fireEvent.changeText(on().getByLabelText('Quote'), 'Best in Yaba.');
  await bar('Done');
  await waitFor(() => expect(sent).toHaveLength(1), { timeout: 3000 });
  expect(sent[0]?.body.draft?.blocks.at(-1)).toMatchObject({
    kind: 'quote',
    text: 'Best in Yaba.',
  });
});

test('removing a block says how to get it back', async () => {
  const sent = watch();
  await opened();
  await block(/^Quote/);
  await fireEvent.press(on().getByRole('button', { name: 'Remove block' }));
  await said('Removed. Undo brings it back.');
  await waitFor(() => expect(sent).toHaveLength(1), { timeout: 3000 });
  expect(sent[0]?.body.draft?.blocks).toHaveLength(4);
});

test('a service missing its price is never dropped in silence', async () => {
  const sent = watch();
  await opened();
  await block(/^Services/);
  await fireEvent.press(on().getByRole('button', { name: 'Add service' }));
  await fireEvent.changeText(
    on().getAllByLabelText('Name').at(-1)!,
    'Trial run',
  );
  await bar('Done');
  expect(words()).toContain('Add a price in whole naira');
  expect(sent).toHaveLength(0);
  await fireEvent.changeText(on().getAllByLabelText('Price').at(-1)!, '20,000');
  await flip(on().getAllByRole('switch', { name: 'Show “from”' }).at(-1)!);
  await bar('Done');
  await waitFor(() => expect(sent).toHaveLength(1), { timeout: 3000 });
  const services = sent[0]?.body.draft?.blocks.find(
    (one) => one.kind === 'services',
  );
  expect(services).toMatchObject({
    items: [{}, {}, { name: 'Trial run', priceMinor: '2000000', from: true }],
  });
});

test('a service left empty isn’t added, and one can be taken off', async () => {
  const sent = watch();
  await opened();
  await block(/^Services/);
  await fireEvent.press(on().getByRole('button', { name: 'Add service' }));
  await fireEvent.press(
    on().getAllByRole('button', { name: 'Remove service' })[0]!,
  );
  await bar('Done');
  await waitFor(() => expect(sent).toHaveLength(1), { timeout: 3000 });
  const services = sent[0]?.body.draft?.blocks.find(
    (one) => one.kind === 'services',
  );
  expect((services as { items: unknown[] }).items).toHaveLength(1);
});

test('an event has the phone’s own date and time', async () => {
  const sent = watch();
  await opened();
  await block(/^Events/);
  await pickDate('event-date', new Date(2027, 1, 20, 12));
  expect(on().queryByTestId('event-time')).toBeTruthy();
  await fireEvent.press(on().getByRole('button', { name: 'Remove time' }));
  await fireEvent.press(on().getByRole('button', { name: 'Add time' }));
  await pickDate('event-time', new Date(2027, 1, 20, 18, 5));
  await bar('Done');
  await waitFor(() => expect(sent).toHaveLength(1), { timeout: 3000 });
  const events = sent[0]?.body.draft?.blocks.find(
    (one) => one.kind === 'events',
  );
  expect(events).toMatchObject({
    items: [{ date: '2027-02-20', time: '18:05' }],
  });
});

test('a video from another site is refused beside the link', async () => {
  await opened();
  await pick('Blocks');
  await pullChoice('Video')!.press();
  await waitFor(() => expect(on().getByLabelText('Link')).toBeTruthy());
  await fireEvent.changeText(on().getByLabelText('Link'), 'vimeo.com/2231');
  await fireEvent(on().getByLabelText('Link'), 'blur');
  expect(words()).toContain('Use a YouTube, TikTok or Audiomack link.');
  expect(barButton('Done')?.off).toBe(true);
  await fireEvent.changeText(
    on().getByLabelText('Link'),
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  );
  expect(barButton('Done')?.off).toBe(false);
});

test('a page open when the design changed elsewhere closes, so an old copy is never kept over it', async () => {
  watch((call) =>
    call === 'PUT /v1/me/studio/draft'
      ? Promise.resolve(refusal(409, 'STUDIO_DRAFT_STALE'))
      : null,
  );
  await opened();
  await pick(/^Journal/);
  await block(/^Quote/);
  expect(on().getByLabelText('Quote')).toBeTruthy();
  await said('This design changed somewhere else');
  expect(on().queryByLabelText('Quote')).toBeNull();
});

test('Publish with something wrong shows what to fix, and fixing it lets it be asked', async () => {
  broken(
    { id: 'emptyone', kind: 'text', variant: 'heading', text: '' },
    { id: 'goodones', kind: 'quote', text: 'Lovely.' },
  );
  await opened();
  await bar('Publish');
  await said('Before you publish');
  expect(alerts).not.toHaveBeenCalled();
  await pullChoice('Remove the block')!.press();
  // Nothing left to fix: back at Design, where Publish is.
  await waitFor(() =>
    expect(on().getByRole('radio', { name: 'Style' })).toBeTruthy(),
  );
  await bar('Publish');
  await asked('Publish your page?');
});

test('a fix that needs words opens that block', async () => {
  broken({ id: 'mypicture', kind: 'photo', imageId: 'aaaa1111', alt: '' });
  await opened();
  await bar('Publish');
  await said('Before you publish');
  await pullChoice('Add a description')!.press();
  await waitFor(() => expect(on().getByLabelText('Description')).toBeTruthy());
  // Back from it, unfixed, is what is still to fix.
  await goBack();
  await said('Before you publish');
  expect(on().queryByLabelText('Description')).toBeNull();
  // Fixed, it is Design again, on its blocks.
  await pullChoice('Add a description')!.press();
  await waitFor(() => expect(on().getByLabelText('Description')).toBeTruthy());
  await fireEvent.changeText(on().getByLabelText('Description'), 'A bride');
  await bar('Done');
  await waitFor(() => expect(radio('Blocks')).toBeChecked());
});

test('a cover of TipMe’s waits for Publish as a draft', async () => {
  const cover = PICTURE_COVERS[0]!;
  const sent = watch();
  await opened();
  await pick('Cover');
  await pick(cover.name);
  await waitFor(() => expect(sent).toHaveLength(1), { timeout: 3000 });
  expect(sent[0]?.path).toBe('PUT /v1/me/studio/cover-design');
  expect(sent[0]?.body).toMatchObject({ design: cover.id });
});

test('on Free a moving cover that needs Pro says so and isn’t chosen', async () => {
  onFree();
  const sent = watch();
  await opened();
  await pick('Cover');
  await fireEvent.press(
    screen.getAllByRole('radio', { name: /, comes with Pro$/ })[0]!,
  );
  await said('comes with Pro.');
  await act(async () => jest.advanceTimersByTimeAsync(2000));
  expect(sent).toEqual([]);
});

test('a template says what it changes before it does, and Undo takes it off', async () => {
  const sent = watch();
  await opened();
  await fireEvent.press(row(/^Start from a template/));
  await said('Templates');
  await fireEvent.press(row(/^Musician/));
  await asked('Use the Musician template?');
  await answer('Cancel');
  expect(sent).toHaveLength(0);
  await fireEvent.press(row(/^Musician/));
  await answer('Use it');
  await screen.findByRole('radio', { name: 'Style' });
  await waitFor(() => expect(sent).toHaveLength(1), { timeout: 3000 });
  expect(sent[0]?.body.draft?.template).toBe('musician');
  expect(barButton('Undo')).toBeNull();
});

test('setup’s template asks before it changes a page that has a design', async () => {
  const sent = watch();
  await opened(`${PATH}?template=musician`);
  await asked('Use the Musician template?');
  await answer('Not now');
  expect(sent).toHaveLength(0);
  expect(radio(/^Linen/)).toBeChecked();
});

test('a design that didn’t load can be asked for again', async () => {
  let down = true;
  const before = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) =>
    down && new URL(input).pathname === '/v1/me/studio'
      ? refusal(500, 'INTERNAL_ERROR')
      : before(input, init)) as typeof fetch;
  await open(PATH);
  await said('That didn’t load');
  down = false;
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByRole('radio', { name: 'Style' });
});

test('with the studio switched off, the page stays as it is and says so', async () => {
  const before = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) =>
    new URL(input).pathname === '/v1/me/studio'
      ? refusal(404, 'NOT_FOUND')
      : before(input, init)) as typeof fetch;
  await open(PATH);
  await said('This isn’t open yet');
  expect(barButton('Publish')).toBeNull();
  expect(barButton('Close')).toBeTruthy();
});

test('a price already on the page is written as the page writes it', async () => {
  await opened();
  await block(/^Services/);
  const prices = on().getAllByLabelText('Price');
  expect(prices[0]!.props.value).toBe('35,000');
  expect(barButton('Done')?.off).toBe(true);
});
