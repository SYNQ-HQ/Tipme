import '~/native/boot';
import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { usePaymentMode } from '@/components/payment-mode-context';
import { Release } from '~/shell/release';

const answerMadeUp = globalThis.fetch;
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  globalThis.fetch = answerMadeUp;
});
const Mode = () => <Text>{`payments ${usePaymentMode()}`}</Text>;
const live = () =>
  Response.json({
    data: { paymentProvider: 'bachs-live', paymentsLive: true },
  });
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

/** Each ask gets the next answer; the last one is repeated. */
function answers(...list: (() => Response)[]) {
  const asked = jest.fn(async () => {
    const answer = list.length > 1 ? list.shift()! : list[0]!;
    return answer();
  });
  globalThis.fetch = asked as unknown as typeof fetch;
  return asked;
}
const noNetwork = () => {
  throw new TypeError('Network request failed');
};
const serverError = () => Response.json({}, { status: 503 });

test.each([
  ['nobody answered', noNetwork],
  ['the server was busy', serverError],
])(
  '%s when the app opened: it asks again by itself, and payments open',
  async (_, first) => {
    const asked = answers(first, first, live);
    await render(
      <Release>
        <Mode />
      </Release>,
    );
    await wait(0);
    expect(screen.getByText('payments closed')).toBeTruthy();
    await wait(30_000);
    expect(screen.getByText('payments live')).toBeTruthy();
    // Known now: nothing more is asked.
    const soFar = asked.mock.calls.length;
    await wait(10 * 60_000);
    expect(asked).toHaveBeenCalledTimes(soFar);
  },
);

test('with no answer for long it asks gently, and stops when the app is closed', async () => {
  const asked = answers(noNetwork);
  const app = await render(
    <Release>
      <Mode />
    </Release>,
  );
  await wait(10 * 60_000);
  expect(asked.mock.calls.length).toBeLessThan(25);
  await app.unmount();
  const soFar = asked.mock.calls.length;
  await wait(10 * 60_000);
  expect(asked).toHaveBeenCalledTimes(soFar);
});
