import { answerFrom, type DemoPart } from '~/demo/answer';
import { later } from '~/demo/dates';

const part: DemoPart = {
  reads: { '/v1/a?x=1': { data: 'one' }, '/v1/a': { data: 'plain' } },
  routes: [
    [
      'POST',
      /^\/v1\/b\/(\w+)$/,
      ({ match, body }) => ({ data: { id: match[1], body } }),
    ],
    ['GET', /^\/v1\/wrong$/, () => ({ status: 409, error: { code: 'BUSY' } })],
  ],
};
const ask = async (path: string, init?: RequestInit) => {
  const { response, refused } = await answerFrom([part], path, init);
  return { status: response.status, json: await response.json(), refused };
};

test('a page gets the answer recorded for its exact question, else the one for the path', async () => {
  expect((await ask('/v1/a?x=1')).json).toEqual({ data: 'one' });
  expect((await ask('/v1/a?x=2')).json).toEqual({ data: 'plain' });
});
test('a change the demo knows is answered with what was sent', async () => {
  const sent = await ask('/v1/b/7', { method: 'POST', body: '{"n":1}' });
  expect(sent.json).toEqual({ data: { id: '7', body: { n: 1 } } });
});
test('a change the demo does not know is refused, never pretended', async () => {
  const sent = await ask('/v1/c', { method: 'POST', body: '{}' });
  expect(sent).toMatchObject({
    status: 403,
    refused: true,
    json: { error: { code: 'DEMO_ONLY' } },
  });
});
test('an unknown read is missing, and a wrong answer keeps its code', async () => {
  expect((await ask('/v1/nothing')).status).toBe(404);
  expect(await ask('/v1/wrong')).toMatchObject({
    status: 409,
    json: { error: { code: 'BUSY' } },
  });
});
test('the recorded week moves with today, by whole weeks, so Monday stays Monday', () => {
  const moved = later(
    {
      at: '2026-12-26T00:48:13.315Z',
      day: '2026-12-25',
      week: '2026-W52',
      name: '2026 set',
    },
    new Date('2027-01-15T10:00:00Z'),
  );
  expect(moved).toEqual({
    at: '2027-01-09T00:48:13.315Z',
    day: '2027-01-08',
    week: '2027-W01',
    name: '2026 set',
  });
});
