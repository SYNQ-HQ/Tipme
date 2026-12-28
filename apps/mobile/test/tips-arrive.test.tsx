import '~/native/boot';
import type { MyTipRow, TipTotals } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
import { open } from './open';

jest.mock('~/demo/arriving', () => ({
  ...jest.requireActual<object>('~/demo/arriving'),
  ARRIVES_AFTER_MS: 1_000,
}));

const read = async <T,>(path: string): Promise<T> => {
  const result = await apiFetch<T>(path);
  if (!result.ok) throw new Error(`${path}: ${result.code}`);
  return result.data;
};
const figures = async () => ({
  first: (await read<{ items: MyTipRow[] }>('/v1/me/tips')).items[0]
    ?.supporterLabel,
  count: (await read<TipTotals>('/v1/me/tip-totals')).allCount,
  balance: (
    await read<{ withdrawableMinor: string }>('/v1/me/withdrawal-quote')
  ).withdrawableMinor,
  earned: (await read<{ allTime: { netMinor: string } }>('/v1/me/earnings'))
    .allTime.netMinor,
});

test('a tip that comes in while Home is open is on Home and in every total', async () => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  const before = await figures();
  expect(before.first).toBe('Femi');
  await screen.findAllByText(/For the bridal look/, {}, { timeout: 5_000 });
  await screen.findAllByText(/₦77,250/, {}, { timeout: 5_000 });
  const after = await figures();
  const more = (now: string, was: string) => BigInt(now) - BigInt(was);
  expect(after.first).toBe('Halima');
  expect(after.count).toBe(before.count + 1);
  expect(more(after.balance, before.balance)).toBe(485_000n);
  expect(more(after.earned, before.earned)).toBe(485_000n);
}, 20_000);
