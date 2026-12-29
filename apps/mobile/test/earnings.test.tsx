import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { apiFetch } from '@/lib/session-client';
import { startOver } from './made-up';
import { open, wordsOn, ROUTES } from './open';

// The iPhone's own look has its own tests.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

const answerMadeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = answerMadeUp;
  writeAmountsHidden(false);
});
const press = async (name: string | RegExp) =>
  fireEvent.press(screen.getByRole('button', { name }));

onAndroid(
  'Earnings on Pro: the total, the chart, the figures and one period, stepped earlier',
  async () => {
    await open('/dashboard/earnings');
    await waitFor(() =>
      expect(screen.getByTestId('earnings-total')).toHaveTextContent('₦72,400'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('earnings-tiles')).toHaveTextContent(/₦76,000/),
    );
    expect(screen.getByRole('image', { name: /Nov|Dec/ })).toBeTruthy();
    expect(screen.getByTestId('earnings-plan')).toHaveTextContent(
      /Pro kept ₦200 more for you/,
    );
    await screen.findByTestId('earnings-period');
    expect(screen.getByRole('button', { name: 'Later' })).toBeDisabled();
    await press('Earlier');
    await waitFor(() =>
      expect(screen.getByTestId('earnings-period')).toHaveTextContent(
        /₦25,850/,
      ),
    );
    expect(screen.getByRole('button', { name: 'Later' })).toBeEnabled();
  },
);

onAndroid(
  'hidden amounts leave neither a figure nor the height of a bar',
  async () => {
    writeAmountsHidden(true);
    await open('/dashboard/earnings');
    await screen.findByTestId('earnings-plan');
    await screen.findByTestId('earnings-period');
    // Pro's price is everyone's, so it stays.
    const words = wordsOn(screen).replace('Pro is ₦5,000 a month', '');
    expect(words).not.toMatch(/₦\s?\d/);
    const read = screen
      .getAllByRole('image')
      .map((one) => one.props.accessibilityLabel as string);
    expect(read.join(' ')).not.toMatch(/₦\s?\d/);
  },
);

onAndroid(
  'a Free account sees its totals and an example, never Pro’s chart',
  async () => {
    startOver();
    await apiFetch('/v1/me/profile', {
      method: 'PATCH',
      body: { plan: 'free' },
    });
    await renderRouter(ROUTES, { initialUrl: '/dashboard/earnings' });
    await screen.findByText('See how your tips grow');
    expect(screen.getByTestId('earnings-total')).toHaveTextContent('₦72,400');
    await screen.findByTestId('earnings-plan');
    expect(
      screen.getByRole('image', { name: 'An example chart, not your tips' }),
    ).toBeTruthy();
    expect(screen.queryByTestId('earnings-period')).toBeNull();
    expect(screen.queryByLabelText('Range')).toBeNull();
  },
);

onAndroid(
  'a chart that can’t be read leaves the total, and offers another try',
  async () => {
    globalThis.fetch = (async (input: string, init?: RequestInit) =>
      /\/earnings\/trend/.test(input)
        ? new Response('{"error":{"code":"INTERNAL_ERROR"}}', { status: 500 })
        : answerMadeUp(input, init)) as typeof fetch;
    await open('/dashboard/earnings');
    await screen.findByText('We couldn’t load the chart.');
    await waitFor(() =>
      expect(screen.getByTestId('earnings-total')).toHaveTextContent('₦72,400'),
    );
    globalThis.fetch = answerMadeUp;
    await press('Try again');
    await waitFor(() =>
      expect(screen.queryByText('We couldn’t load the chart.')).toBeNull(),
    );
  },
);
