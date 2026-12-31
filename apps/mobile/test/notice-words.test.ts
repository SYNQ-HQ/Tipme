import { noticeWords, sinceMidnight } from '~/shell/notice-words';

const notice = (kind: string, title: string, body: string) => ({
  kind,
  title,
  body,
  createdAt: '2026-12-29T14:22:00Z',
});

test('a tip says who, and its amount stands apart', () => {
  expect(
    noticeWords(notice('tip', 'You got a tip', '₦4,850 from Femi')),
  ).toEqual({ title: 'Femi tipped you', small: null, value: '₦4,850' });
  // Older ones were written with the bank's letters.
  expect(
    noticeWords(
      notice('tip', 'You got a tip', 'NGN 4,850.00 from Femi from Yaba'),
    ),
  ).toEqual({
    title: 'Femi from Yaba tipped you',
    small: null,
    value: '₦4,850',
  });
  expect(
    noticeWords(notice('tip', 'You got a tip', 'NGN 4,850.50 from Anonymous')),
  ).toEqual({ title: 'Anonymous tipped you', small: null, value: '₦4,850.50' });
  // Words this doesn't know stay as they were sent.
  expect(noticeWords(notice('tip', 'You got a tip', 'Open it'))).toEqual({
    title: 'You got a tip',
    small: 'Open it',
    value: null,
  });
});

test('a milestone is said calmly, once', () => {
  expect(
    noticeWords(
      notice(
        'moment',
        '10 tips! People keep coming back to tip you.',
        'Share it on your page if you like.',
      ),
    ),
  ).toEqual({
    title: '10 tips',
    small: 'People keep coming back to tip you.',
    value: null,
  });
  expect(
    noticeWords(
      notice('moment', 'Someone left you a lovely note.', 'Share it'),
    ),
  ).toEqual({
    title: 'Someone left you a lovely note.',
    small: null,
    value: null,
  });
});

test('a notice about a plan the app doesn’t sell asks for no payment', () => {
  expect(
    noticeWords(
      notice(
        'business_pro_ending',
        'Business Pro ends soon',
        'Business Pro for Mama’s ends on 3 Jan. Renew to keep it.',
      ),
    ).small,
  ).toBe('Business Pro for Mama’s ends on 3 Jan.');
});

test('today is counted from midnight in Lagos', () => {
  const now = Date.parse('2026-12-29T23:30:00Z'); // Half past midnight on the 30th.
  expect(sinceMidnight('2026-12-29T23:05:00Z', now)).toBe(true);
  expect(sinceMidnight('2026-12-29T22:55:00Z', now)).toBe(false);
});
