import '~/native/boot';
import { open } from './open';

/** What stands between a page's screen and its scroll. */
const between = (screen: Awaited<ReturnType<typeof open>>) => {
  const scroll = screen.container
    .queryAll((one) => one.type === 'RCTScrollView')
    .at(-1)!;
  const found: string[] = [];
  for (
    let one = scroll.parent;
    one && one.type !== 'RNSScreenContentWrapper';
    one = one.parent
  )
    found.push(String(one.type));
  return found;
};

// The phone looks only a few views down for the scroll whose page name it shrinks. One box more, and the large
// name stays where it is while the page slides under it (seen on the simulator, 29 Dec 2026).
test.each(['/dashboard/tips', '/dashboard/qr', '/dashboard/page'])(
  '%s has nothing around its scroll',
  async (path) => {
    expect(between(await open(path))).toEqual([]);
  },
);
