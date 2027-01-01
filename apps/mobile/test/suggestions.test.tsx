import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import type { HomeSuggestion, MyPro } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
import { offerNoMore } from '~/alerts/alerts';
import { shop } from '~/pro/shop';
import { say } from '~/ui/toast';
import { json, refused, stubServer } from './growing-server';
import me from './made-up/data/me.json';
import { open, wordsOn } from './open';
import { at, button, follow, press } from './seen';

// The one quiet suggestion on Home (the board, batch 42), as the website says it, with the store's own price: and
// where the store doesn't sell Pro, only the free one.
const server = stubServer();
beforeEach(() => {
  localStorage.clear();
  say('');
  // Asked and answered: that question comes before any suggestion.
  offerNoMore('adaeze');
});
let price: jest.SpyInstance | null = null;
afterEach(() => {
  price?.mockRestore();
  price = null;
});
/** What this phone's store asks for Pro. */
const asks = (shown: string, nairaMinor: string) =>
  (price = jest.spyOn(shop, 'price').mockResolvedValue({ shown, nairaMinor }));
/** The page's words, an amount among them read as part of its sentence. */
const page = () =>
  wordsOn(screen)
    .replace(/\s+/g, ' ')
    .replace(/ ([.,?])/g, '$1');
const words = (one: string) =>
  waitFor(() => expect(page()).toContain(one), { timeout: 5000 });
const NO = 'GET /v1/me/suggestions?pro=no';
const PHONE = 'GET /v1/me/suggestions?pro=phone';
const suggest =
  (home: HomeSuggestion | null, priceMinor: string | null = '300000') =>
  () =>
    json({ data: { home, priceMinor, team: false } });
const FREE = suggest({ kind: 'first_code', daysTipped: 21, days: 30 });
const onFree = async (more: Partial<MyPro> = {}) => {
  const mine = await apiFetch<MyPro>('/v1/me/pro');
  if (!mine.ok) throw new Error('there is no plan');
  server.answers['GET /v1/me/pro'] = () =>
    json({
      data: {
        ...mine.data,
        plan: 'free',
        source: null,
        current: null,
        store: null,
        price: { amountMinor: '300000', currency: 'NGN', interval: 'month' },
        ...more,
      },
    });
};
/** Each of these is on the page. */
const says = async (...all: string[]) => {
  for (const one of all) await words(one);
};
const home = async () => {
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
};

test('the free code first, and “Make a code” goes to where they are made', async () => {
  server.answers[PHONE] = FREE;
  await home();
  await says(
    'You were tipped on 21 of the last 30 days',
    'Give a place its own code, and see what it brings. Your first one is free.',
  );
  await follow('Make a code');
  await at('/dashboard/campaigns/new');
});

test('it is right under the balance, where nobody has to scroll to it', async () => {
  server.answers[PHONE] = FREE;
  await home();
  await words('You were tipped on 21 of the last 30 days');
  const all = page();
  const card = all.indexOf('You were tipped on 21');
  expect(card).toBeGreaterThan(all.indexOf('₦'));
  // Before the newest note, and the tips.
  expect(card).toBeLessThan(all.indexOf('Merry Christmas'));
  expect(card).toBeLessThan(all.indexOf('Recent tips'));
});

test('“Not now” puts it away for a month, and says so', async () => {
  server.answers[PHONE] = FREE;
  await home();
  await press('Not now');
  await words('Hidden for a month');
  expect(page()).not.toContain('You were tipped on 21');
  expect(server.sent).toEqual([
    { url: '/v1/me/suggestions/not-now', body: { kind: 'first_code' } },
  ]);
});
test('“Not now” that didn’t reach TipMe: it comes back', async () => {
  server.answers[PHONE] = FREE;
  server.answers['POST /v1/me/suggestions/not-now'] = () =>
    refused('INTERNAL_ERROR');
  await home();
  await press('Not now');
  await words('That didn’t work. Try again.');
  await words('You were tipped on 21 of the last 30 days');
});

test('one for Pro says what the phone’s store asks, not the website’s price', async () => {
  await onFree();
  server.answers[PHONE] = suggest({
    kind: 'more_codes',
    code: 'Salon mirror',
    tips: 8,
    of: 24,
  });
  await home();
  await says(
    'Salon mirror brought 8 of your last 24 tips',
    'Pro gives your other places their own codes too. ₦5,000.00 a month.',
  );
  expect(page()).not.toContain('₦3,000');
  await follow('See Pro');
  await at('/dashboard/pro');
});
test('what Pro would have saved is worked out again from the store’s price', async () => {
  await onFree();
  // 640 more after 3,000 is 3,640 before it: at 3,200, it is 440.
  asks('₦3,200', '320000');
  server.answers[PHONE] = suggest({
    kind: 'saving',
    savedMinor: '64000',
    tipsMinor: '18200000',
  });
  await home();
  await says(
    'On Pro you’d have kept ₦440 more last month',
    'That’s after paying ₦3,200 for it. You got ₦182,000 in tips.',
  );
});
test('at the store’s price it would have saved nothing: it isn’t said', async () => {
  await onFree();
  asks('₦5,000', '500000');
  server.answers[PHONE] = suggest({
    kind: 'saving',
    savedMinor: '64000',
    tipsMinor: '18200000',
  });
  await home();
  await waitFor(() => expect(price).toHaveBeenCalled());
  await screen.findByText('Recent tips');
  expect(page()).not.toMatch(/On Pro you’d|See Pro/);
});
test('hiding amounts hides what is theirs, and not what Pro costs', async () => {
  await onFree();
  asks('₦3,000', '300000');
  server.answers[PHONE] = suggest({
    kind: 'saving',
    savedMinor: '64000',
    tipsMinor: '18200000',
  });
  await home();
  await words('You got ₦182,000 in tips.');
  await press('Hide amounts');
  await waitFor(() => expect(page()).not.toContain('182,000'));
  expect(page()).toContain('That’s after paying ₦3,000 for it.');
  expect(page()).not.toContain('₦640');
});

test('where the store doesn’t sell Pro, only the free one is asked for', async () => {
  await onFree({ storeSales: null });
  server.answers[PHONE] = suggest({ kind: 'style', style: 'stage', times: 3 });
  server.answers[NO] = FREE;
  await home();
  await words('You were tipped on 21 of the last 30 days');
  expect(page()).not.toContain('Still thinking');
});

test('a style they keep trying opens Design with it on, and nothing on their page changes', async () => {
  await onFree();
  server.answers[PHONE] = suggest({ kind: 'style', style: 'stage', times: 3 });
  await home();
  await says(
    'Still thinking about Stage?',
    'You’ve tried it 3 times. It comes with Pro, ₦5,000.00 a month.',
  );
  await follow('See it');
  await at('/dashboard/studio');
  expect(
    await screen.findByRole('radio', { name: /^Stage/, checked: true }),
  ).toBeTruthy();
  expect(server.sent.filter((one) => /publish/.test(one.url))).toEqual([]);
});
test('trying a Pro style in Design is remembered; a free one isn’t', async () => {
  await onFree();
  const studio = me['/v1/me/studio'].data;
  server.answers['GET /v1/me/studio'] = () =>
    json({
      data: {
        ...studio,
        plan: 'free',
        context: { ...studio.context, plan: 'free' },
      },
    });
  await open('/dashboard/studio');
  await fireEvent.press(await screen.findByRole('radio', { name: /^Clear/ }));
  await fireEvent.press(await screen.findByRole('radio', { name: /^Stage/ }));
  await waitFor(() =>
    expect(server.sent).toContainEqual({
      url: '/v1/me/suggestions/style-tries',
      body: { style: 'stage' },
    }),
  );
  expect(
    server.sent.filter((one) => one.url.endsWith('style-tries')),
  ).toHaveLength(1);
});

test('nothing is suggested while something needs them, or money is on its way', async () => {
  server.answers[PHONE] = FREE;
  server.answers['GET /v1/me/activity'] = () =>
    json({
      data: [
        {
          kind: 'withdrawal',
          id: 'out-1',
          at: new Date().toISOString(),
          amountMinor: '1995000',
          state: 'processing',
          supporterLabel: null,
          bank: null,
        },
        ...me['/v1/me/activity'].data,
      ],
    });
  await home();
  await words('is on its way');
  expect(page()).not.toContain('You were tipped on 21');
});

/* ---------- The Pro page ---------- */

const worth = (tips30Minor: string, lastMonth: object | null = null) =>
  onFree({ worth: { tips30Minor, lastMonth } as MyPro['worth'] });

test('the Pro page leads with what Pro does, and says when Free is enough', async () => {
  await worth('12000000');
  await open('/dashboard/pro');
  await says('Do more with your page', '₦5,000.00 a month');
  await says(
    'Free is enough for now',
    'You got ₦120,000 in tips in the last 30 days. The lower fee only pays for Pro above ₦250,000.',
  );
  expect(page()).not.toMatch(/Keep more of every tip|12 weeks/);
  await button('Get Pro');
});
test('the Pro page says what it would have saved, at the store’s price', async () => {
  await worth('18200000', { savedMinor: '64000', tipsMinor: '18200000' });
  asks('₦3,000', '300000');
  await open('/dashboard/pro');
  await says(
    'Pro would have saved you ₦640 last month',
    'You got ₦182,000 in tips. That’s after paying ₦3,000 for Pro.',
  );
});
test('with suggestions off, the Pro page stays as it was', async () => {
  await onFree();
  await open('/dashboard/pro');
  await words('Keep more of every tip');
  expect(page()).not.toMatch(/Do more with your page|Free is enough/);
});
