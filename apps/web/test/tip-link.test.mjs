import assert from 'node:assert/strict';
import { test } from 'node:test';
import { developerApiOn } from '../src/lib/embed/developer-api-on.ts';
import { isEmbedPath } from '../src/lib/embed/embed-path.ts';
import { openTip } from '../src/lib/embed/open-tip.ts';
import { tipPath } from '../src/lib/embed/tip-path.ts';

// Public API step 7 (plan Tasks 4–5): what a tap on the embed opens, and how.

test('a tap opens the tip page with the starting amount and the tag, nothing else', () => {
  assert.equal(tipPath('ada', null, null), '/@ada');
  assert.equal(tipPath('ada', 500000, null), '/@ada?amount=5000');
  assert.equal(tipPath('ada', 500000, 'menu'), '/@ada?amount=5000&src=menu');
  assert.equal(tipPath('ada', null, 'table-4'), '/@ada?src=table-4');
});

const click = (over = {}) => {
  const event = {
    defaultPrevented: false,
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
    ...over,
  };
  return event;
};
const windowWith = ({ fine, opens }) => {
  const opened = [];
  return {
    opened,
    matchMedia: (query) => ({ matches: query === '(pointer: fine)' && fine }),
    open: (...args) => {
      opened.push(args);
      return opens ? {} : null;
    },
  };
};

test('a computer gets a popup; the link’s own new tab otherwise (decision 4)', () => {
  const desk = windowWith({ fine: true, opens: true });
  const event = click();
  assert.ok(openTip(event, 'https://usetipme.xyz/@ada', desk));
  assert.deepEqual(desk.opened, [
    ['https://usetipme.xyz/@ada', 'tipme-tip', 'popup,width=480,height=780'],
  ]);
  assert.equal(event.prevented, true);

  // A blocked popup: the link opens its new tab.
  const blocked = windowWith({ fine: true, opens: false });
  const second = click();
  assert.equal(openTip(second, '/@ada', blocked), null);
  assert.equal(second.prevented, false);

  // A phone: no popup at all.
  const phone = windowWith({ fine: false, opens: true });
  const tap = click();
  assert.equal(openTip(tap, '/@ada', phone), null);
  assert.deepEqual(phone.opened, []);
  assert.equal(tap.prevented, false);
});

test('a modified click is the browser’s own (new tab, new window)', () => {
  for (const over of [
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
    { defaultPrevented: true },
  ]) {
    const desk = windowWith({ fine: true, opens: true });
    assert.equal(openTip(click(over), '/@ada', desk), null);
    assert.deepEqual(desk.opened, []);
  }
});

test('the /embed frame answers only while the developer API is open', () => {
  assert.equal(developerApiOn({ developerApi: true }), true);
  for (const release of [
    { developerApi: false },
    {},
    null,
    'yes',
    { developerApi: 'true' },
  ])
    assert.equal(developerApiOn(release), false);
});

test('only /embed/… counts as the frame', () => {
  assert.equal(isEmbedPath('/embed/ada'), true);
  for (const path of ['/embed', '/embedded', '/@ada', '/dashboard/embed/x'])
    assert.equal(isEmbedPath(path), false, path);
});
