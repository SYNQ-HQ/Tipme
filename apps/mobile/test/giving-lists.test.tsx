import '~/native/boot';
import { churchAs, forgetAnswers } from './giving-help';
import { open, wordsOn } from './open';

const at = (part: string) => `/dashboard/giving?part=${part}`;
afterEach(forgetAnswers);
test('a branch admin sees the organisation’s purposes and can’t change them', async () => {
  await churchAs({ role: 'branch_admin' });
  const screen = await open(at('cats'));
  await screen.findByText('At every branch');
  expect(wordsOn(screen)).toContain(
    'The owner and HQ admins look after these.',
  );
  expect(screen.queryByRole('button', { name: /^Tithe/ })).toBeNull();
});
