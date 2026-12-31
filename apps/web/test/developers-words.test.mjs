import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  countOf,
  deliveryTag,
  endpointUrlError,
  eventsLabel,
  hostPath,
  keyFieldErrors,
  lastAnswer,
  lines,
  logTime,
  madeOn,
  maskEmail,
  maskKey,
  maskSecret,
  offSince,
  meterTone,
  planName,
  refusal,
  requestLogPath,
  sayFor,
  statusTone,
  stepsOf,
  triesOf,
  whenUsed,
} from '../src/lib/developers/developer-words.ts';

// Public API step 6b: the board's words (artifact WuaZC9HXBo6ezBisVDKGG3, #/developers D1–D5) for
// the data the step 6a routes answer. Lagos time throughout (the board's caption says so).

const NOW = new Date('2026-12-17T11:30:00Z'); // 12:30 in Lagos

test('a key is its prefix, four dots and its last four (D2 notes)', () => {
  assert.equal(maskKey('tm_live_sk_', 'h3Kd'), 'tm_live_sk_••••h3Kd');
  assert.equal(maskKey('tm_test_pk_', 'AbC9'), 'tm_test_pk_••••AbC9');
});

test('a signing secret is its prefix, four dots and its last four, when known (review of #545)', () => {
  assert.equal(maskSecret('Ab9z'), 'tm_whsec_••••Ab9z');
  // An endpoint whose last 4 isn't known yet: the dots alone, as before.
  assert.equal(maskSecret(null), 'tm_whsec_••••');
});

test('when an endpoint went off: only while it is off and the moment is known (review of #545)', () => {
  const off = { enabled: false, disabledAt: '2026-12-17T09:41:00Z' };
  assert.equal(offSince(off, NOW), 'Today, 10:41');
  assert.equal(
    offSince({ ...off, disabledAt: '2026-12-15T12:05:00Z' }, NOW),
    '15 Dec 2026, 13:05',
  );
  assert.equal(offSince({ ...off, disabledAt: null }, NOW), null);
  assert.equal(offSince({ ...off, enabled: true }, NOW), null);
});

test('last used: today, yesterday, a date, or not yet', () => {
  assert.equal(whenUsed('2026-12-17T09:41:00Z', NOW), 'Today, 10:41');
  assert.equal(whenUsed('2026-12-16T17:20:00Z', NOW), 'Yesterday, 18:20');
  assert.equal(whenUsed('2026-12-15T12:05:00Z', NOW), '15 Dec 2026, 13:05');
  assert.equal(whenUsed(null, NOW), 'Not used yet');
  // 23:30 UTC on the 16th is already the 17th in Lagos.
  assert.equal(whenUsed('2026-12-16T23:30:00Z', NOW), 'Today, 00:30');
});

test('made on, log time', () => {
  assert.equal(madeOn('2026-12-12T08:00:00Z'), '12 Dec 2026');
  assert.equal(logTime('2026-12-17T10:04:12Z'), '17 Dec, 11:04:12');
});

test('plan names', () => {
  assert.equal(planName('free'), 'Free');
  assert.equal(planName('pro'), 'Pro');
  assert.equal(planName('business_pro'), 'Business Pro');
});

test('events chosen', () => {
  assert.equal(eventsLabel(['*']), 'All events');
  assert.equal(
    eventsLabel(['checkout.paid', 'checkout.expired']),
    'checkout.paid, checkout.expired',
  );
});

test('a delivery’s last answer: the code, or the board’s fixed words', () => {
  const d = (o) => ({ lastStatusCode: null, lastError: null, ...o });
  assert.equal(
    lastAnswer(d({ lastStatusCode: 500, lastError: 'http_status' })),
    '500',
  );
  assert.equal(
    lastAnswer(d({ lastError: 'timeout' })),
    'No answer in 10 seconds',
  );
  assert.equal(
    lastAnswer(d({ lastError: 'refused_address' })),
    'Address not allowed',
  );
  assert.equal(lastAnswer(d({ lastError: 'dns_failed' })), 'Name not found');
  assert.equal(
    lastAnswer(d({ lastError: 'connection_failed' })),
    'Couldn’t connect',
  );
  assert.equal(
    lastAnswer(d({ lastError: 'redirect' })),
    'Answered with a redirect',
  );
  assert.equal(lastAnswer(d({})), '—');
});

test('delivery tags and tries', () => {
  assert.deepEqual(deliveryTag('succeeded'), {
    tone: 'ok',
    text: 'Delivered',
    dot: false,
  });
  assert.deepEqual(deliveryTag('pending'), {
    tone: 'warn',
    text: 'Retrying',
    dot: true,
  });
  assert.deepEqual(deliveryTag('failed'), {
    tone: 'bad',
    text: 'Failed',
    dot: false,
  });
  assert.equal(triesOf({ attempts: 3, eventType: 'tip.paid' }), '3 of 9');
  // A test ping is tried once, never retried (6a decision 6, M6).
  assert.equal(triesOf({ attempts: 1, eventType: 'ping' }), '1 of 1');
});

test('status tones (D4)', () => {
  assert.equal(statusTone(201), 'ok');
  assert.equal(statusTone(404), 'warn');
  assert.equal(statusTone(429), 'warn');
  assert.equal(statusTone(500), 'bad');
});

test('meters: warn from 80 %, bad at the cap', () => {
  assert.equal(meterTone(1284, 5000), '');
  assert.equal(meterTone(4210, 5000), 'warn');
  assert.equal(meterTone(5000, 5000), 'bad');
  assert.equal(meterTone(0, 0), '');
});

test('a count that couldn’t be read is a dash, never null', () => {
  assert.equal(countOf(null), '—');
  assert.equal(countOf(1284), '1,284');
  assert.equal(countOf(0), '0');
});

test('emails are masked as the board draws them', () => {
  assert.equal(maskEmail('ezinne@example.com'), 'e••••@example.com');
  assert.equal(maskEmail(null), 'your email');
});

test('the URL without its scheme, for the endpoint head', () => {
  assert.equal(
    hostPath('https://shop.example.com/webhooks/tipme'),
    'shop.example.com/webhooks/tipme',
  );
});

test('lines: one per line, trimmed, blanks dropped', () => {
  assert.deepEqual(lines(' https://a.example \n\nhttps://b.example\n'), [
    'https://a.example',
    'https://b.example',
  ]);
});

test('steps tick each on their own; the first undone one is now', () => {
  const steps = {
    testKey: true,
    testCall: false,
    testCheckoutPaid: false,
    testEndpoint: true,
    liveKey: false,
  };
  assert.deepEqual(stepsOf(steps), {
    done: [true, false, false, true, false],
    now: 1,
    count: 2,
  });
  assert.equal(
    stepsOf({
      testKey: true,
      testCall: true,
      testCheckoutPaid: true,
      testEndpoint: true,
      liveKey: true,
    }).now,
    -1,
  );
});

test('D1’s say line follows the board’s states', () => {
  const none = {
    testKey: false,
    testCall: false,
    testCheckoutPaid: false,
    testEndpoint: false,
    liveKey: false,
  };
  assert.equal(sayFor('test', true, none).em, 'never touch real money');
  assert.equal(
    sayFor('test', true, { ...none, testKey: true, testCall: true }).em,
    'pay a test checkout',
  );
  assert.equal(sayFor('live', true, none).em, 'real tips');
  assert.equal(sayFor('live', false, none).em, 'isn’t open yet');
});

test('key fields the server marked, in the board’s words', () => {
  assert.deepEqual(
    keyFieldErrors(
      ['name', 'allowedOrigins', 'returnUrls'],
      'live',
      'https://shop.example.com/checkout',
    ),
    {
      name: 'Enter a name, up to 60 characters.',
      allowedOrigins:
        'Use only the start of the address, like https://shop.example.com. Take off /checkout.',
      returnUrls:
        'http://localhost works only on test keys. Use an https address.',
    },
  );
  assert.equal(
    keyFieldErrors(['allowedOrigins'], 'test', 'shop').allowedOrigins,
    'Use only the start of the address, like https://shop.example.com.',
  );
  assert.equal(
    keyFieldErrors(['returnUrls'], 'test').returnUrls,
    'Use https addresses, or http://localhost, one per line, up to 10.',
  );
  assert.equal(
    keyFieldErrors(['scopes'], 'test').scopes,
    'Choose at least one scope.',
  );
});

test('endpoint address refusals', () => {
  assert.equal(
    endpointUrlError('VALIDATION_FAILED'),
    'Use an https address on the standard port (443). http and other ports aren’t allowed.',
  );
  assert.equal(
    endpointUrlError('WEBHOOK_URL_REFUSED', 'address'),
    'This address is on a private network. Use one on the public internet, or a tunnel that gives you a public https address.',
  );
  assert.equal(
    endpointUrlError('WEBHOOK_URL_REFUSED', 'url'),
    'Use an https address on the standard port (443). http and other ports aren’t allowed.',
  );
});

test('the new refusals, in plain words (brief)', () => {
  assert.equal(
    refusal(
      { code: 'API_KEY_ROLL_RUNNING' },
      { endsAt: '2026-12-18T10:02:00Z' },
    ),
    'A roll is already running for this key type. It ends 18 Dec 2026, 11:02.',
  );
  assert.equal(
    refusal({ code: 'LIVE_KEY_HELD', availableFrom: '2026-12-20T08:00:00Z' }),
    'Live keys and webhooks can be set up from 20 Dec 2026, 09:00, 72 hours after your email changed.',
  );
  assert.equal(
    refusal({
      code: 'WEBHOOK_TEST_ONLY',
      message: 'Test events can only be sent to test endpoints.',
    }),
    'Test events can only be sent to test endpoints.',
  );
  assert.equal(
    refusal({ code: 'CODE_INVALID' }),
    'That code isn’t right. Check it, or send a new code.',
  );
  assert.equal(
    refusal({ code: 'NETWORK' }),
    'We couldn’t reach TipMe. Check your connection and try again.',
  );
  assert.equal(
    refusal({ code: 'SOMETHING', message: 'API words.' }),
    'API words.',
  );
});

test('request log path: filters, cursor, never an empty one', () => {
  assert.equal(
    requestLogPath(
      'test',
      { key: '', status: '', route: '', window: '7d', requestId: '' },
      null,
    ),
    '/v1/me/developer/requests?mode=test&window=7d',
  );
  assert.equal(
    requestLogPath(
      'live',
      {
        key: 'key_abc',
        status: '4xx',
        route: '/v1/checkouts',
        window: 'today',
        requestId: '',
      },
      '123_45',
    ),
    '/v1/me/developer/requests?mode=live&key=key_abc&status=4xx&route=%2Fv1%2Fcheckouts&window=today&cursor=123_45',
  );
});
