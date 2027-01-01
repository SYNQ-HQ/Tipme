import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import { barMenu } from './bar-menu';
import { json, stubServer } from './growing-server';
import me from './made-up/data/me.json';
import recorded from './made-up/data/tips.json';
import { open } from './open';

const server = stubServer();
beforeEach(() => localStorage.clear());

// A page tipped in dollars has one more choice, as on the website. Without words of its own here, choosing it on an
// iPhone took the whole screen down.
test('the tips from abroad can be chosen, where there are any', async () => {
  server.answers['GET /v1/me/tip-totals'] = () =>
    json({
      data: {
        ...me['/v1/me/tip-totals'].data,
        hasAbroad: true,
        abroadCount: 2,
      },
    });
  let asked = 0;
  server.answers['GET /v1/me/tips?status=all&from=abroad&limit=33'] = () => {
    asked += 1;
    return json({
      data: { items: recorded.items.slice(0, 2), nextCursor: null },
    });
  };
  await open('/dashboard/tips');
  const tips = within(await screen.findByTestId('tips'));
  await tips.findByText('Femi');
  if (Platform.OS === 'android')
    await fireEvent.press(
      await tips.findByRole('radio', { name: 'From abroad, 2' }),
    );
  else {
    await waitFor(() =>
      expect(barMenu(/^Filter/)?.items).toContainEqual(
        expect.objectContaining({ title: 'From abroad', subtitle: '2' }),
      ),
    );
    await act(async () => barMenu(/^Filter/)?.choose('From abroad'));
  }
  await waitFor(() => expect(asked).toBe(1));
  if (Platform.OS !== 'android')
    expect(barMenu(/^Filter/)?.name).toBe('Filter, from abroad');
});
