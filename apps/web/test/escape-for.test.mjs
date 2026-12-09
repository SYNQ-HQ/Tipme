import assert from 'node:assert/strict';
import test from 'node:test';
import { escapeFor } from '../src/lib/escape-for.ts';

// A stand-in document: elements are nodes in a tree, with `contains` and `closest` for the
// selectors escapeFor asks about.
class El {
  constructor(tag, attrs = {}, parent = null) {
    this.tag = tag;
    this.attrs = attrs;
    this.parent = parent;
  }
  contains(other) {
    for (let n = other; n; n = n.parent) if (n === this) return true;
    return false;
  }
  isLayer() {
    return (
      (this.tag === 'dialog' && 'open' in this.attrs) ||
      ['dialog', 'alertdialog'].includes(this.attrs.role)
    );
  }
  closest() {
    if (this.isLayer()) return this;
    return this.parent ? this.parent.closest() : null;
  }
}
globalThis.Element = El;
const html = new El('html');
const body = new El('body', {}, html);
const bell = new El('div', { class: 'bell' }, body);
const bellButton = new El('button', {}, bell);
const field = new El('input', {}, body);
const modal = new El('dialog', { open: '' }, body);
const modalField = new El('input', {}, modal);
globalThis.document = { body, documentElement: html, activeElement: body };

const key = (target, extra = {}) => ({
  key: 'Escape',
  defaultPrevented: false,
  isComposing: false,
  target,
  ...extra,
});
const focused = (el) => {
  globalThis.document.activeElement = el;
};

test('Escape with focus on the page (Safari after a click) is the popover’s', () => {
  focused(body);
  assert.equal(escapeFor(bell, key(body)), true);
  focused(null);
  assert.equal(escapeFor(bell, key(body)), true);
});

test('Escape with focus on the popover’s own controls is the popover’s', () => {
  focused(bellButton);
  assert.equal(escapeFor(bell, key(bellButton)), true);
});

test('Escape in a field elsewhere is the field’s: focus stays there', () => {
  focused(field);
  assert.equal(escapeFor(bell, key(field)), false);
});

test('Escape inside another layer (an open dialog) is the dialog’s', () => {
  focused(modalField);
  assert.equal(escapeFor(bell, key(modalField)), false);
  // Even if focus has left the dialog for the page, the key aimed at the dialog stays its.
  focused(body);
  assert.equal(escapeFor(bell, key(modalField)), false);
});

test('other keys, handled keys and an input method’s Escape are never the popover’s', () => {
  focused(body);
  assert.equal(escapeFor(bell, key(body, { key: 'Enter' })), false);
  assert.equal(escapeFor(bell, key(body, { defaultPrevented: true })), false);
  assert.equal(escapeFor(bell, key(body, { isComposing: true })), false);
});
