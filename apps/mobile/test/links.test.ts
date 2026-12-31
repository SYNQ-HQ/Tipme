import { WEB_ORIGIN } from '~/native/config';
import { whereTo } from '~/native/links';

const WEB = 'https://usetipme.xyz';
const at = (href: string) => whereTo(href, WEB);

test('a dashboard page is a screen, by its path or its full address', () => {
  expect(at('/dashboard/tips/abc')).toEqual({
    kind: 'screen',
    to: '/dashboard/tips/abc',
  });
  expect(at(`${WEB}/dashboard/withdraw?x=1`)).toEqual({
    kind: 'screen',
    to: '/dashboard/withdraw?x=1',
  });
});
test('the website answers with and without www, and both are ours', () => {
  const screen = { kind: 'screen', to: '/dashboard/tips' };
  expect(at('https://www.usetipme.xyz/dashboard/tips')).toEqual(screen);
  expect(whereTo(`${WEB}/dashboard/tips`, 'https://www.usetipme.xyz')).toEqual(
    screen,
  );
});
// The API takes a change only from the website's own address, to the letter (deploy/production.env.example).
test('a build with no address of its own names the one the API knows', () => {
  expect(WEB_ORIGIN).toBe('https://www.usetipme.xyz');
});
test('a part of Settings is a screen of its own; a part of another page goes along', () => {
  expect(at('/dashboard/settings#get-paid').to).toBe(
    '/dashboard/settings/get-paid',
  );
  expect(at('/dashboard/giving?organisation=1#people').to).toBe(
    '/dashboard/giving?organisation=1&part=people',
  );
});
test('the admin area, public pages and legal pages open on the website', () => {
  for (const href of [
    '/ops/switches',
    '/@adaeze',
    '/legal/terms',
    '/give/church',
    '/dashboardx',
  ])
    expect(at(href)).toEqual({ kind: 'web', to: `${WEB}${href}` });
});
test('mail and phone links open their own app, and other sites the browser', () => {
  expect(at('mailto:help@usetipme.xyz').kind).toBe('app');
  expect(at('https://example.com/x')).toEqual({
    kind: 'web',
    to: 'https://example.com/x',
  });
});
test('an address that only looks like ours is not a screen', () => {
  expect(at('https://usetipme.xyz.example.com/dashboard').kind).toBe('web');
});
