import { installAddress, installWindow, visitStorage } from '~/native/window';

test('an event reaches who listens for it, and no one after they stop', () => {
  const target = {} as Window;
  installWindow(target as never);
  const heard: string[] = [];
  const listener = (event: { type: string }) => heard.push(event.type);
  target.addEventListener('bank', listener as never);
  target.dispatchEvent({ type: 'bank' } as never);
  target.dispatchEvent({ type: 'other' } as never);
  target.removeEventListener('bank', listener as never);
  target.dispatchEvent({ type: 'bank' } as never);
  expect(heard).toEqual(['bank']);
});
test('what is kept for a visit is cleared with it', () => {
  const visit = visitStorage();
  visit.setItem('code', 'ABC');
  expect(visit.getItem('code')).toBe('ABC');
  visit.clear();
  expect(visit.getItem('code')).toBeNull();
});
test('an invitation in the address is there until it is used', () => {
  const target = {} as Window;
  installAddress(target as never, 'https://web.test', () => {});
  target.location.hash = '#join=ABCDEFGHIJKLMNOP';
  expect(target.location.hash).toBe('#join=ABCDEFGHIJKLMNOP');
  target.history.replaceState(null, '', '/');
  expect(target.location.hash).toBe('');
});
test('a page that notes a step in the browser’s history can', () => {
  const target = {} as Window;
  installAddress(target as never, 'https://web.test', () => {});
  target.history.pushState({ ...target.history.state, chosen: true }, '');
  expect(target.history.state).toBeNull();
});
