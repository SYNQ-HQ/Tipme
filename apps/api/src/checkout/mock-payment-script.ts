// The pretend partner's browser script and card frames (own checkout, step 2), as text the API serves
// while payments are pretend. It has the shape of the real script as used in
// scripts/own-checkout-sandbox.mjs, and like it draws every card box and the bank's step in frames on
// its own address, so the page around them can never read a card number. The browser tests are its
// tests (tests/e2e/own-checkout-page.spec.ts).

export const MOCK_FRAME_PARTS = [
  'controller',
  'cardNumber',
  'cardExpiry',
  'cardCvc',
  // Dollars only: the partner's one box with all three in it (ADR-0018).
  'card',
  'verification',
] as const;
export type MockFramePart = (typeof MOCK_FRAME_PARTS)[number];

const DECLINED =
  'Your bank or wallet provider declined this payment. Try again, contact them, or use another payment method.';

const FIELD: Partial<
  Record<MockFramePart, { label: string; hint: string; autocomplete: string }>
> = {
  cardNumber: {
    label: 'Card number',
    hint: '1234 1234 1234 1234',
    autocomplete: 'cc-number',
  },
  cardExpiry: {
    label: 'Expiry date',
    hint: 'MM / YY',
    autocomplete: 'cc-exp',
  },
  cardCvc: { label: 'Security code', hint: 'CVC', autocomplete: 'cc-csc' },
};

/**
 * The one box for dollars: number, expiry and code in a row, on two rows where it is narrow. Like the
 * partner's (its sandbox, 29 Dec 2026) it draws its own heading, and why a card was refused.
 */
const ONE_BOX = `<div id="all"><b>Card information</b><div id="box"><input id="n" aria-label="Card number" inputmode="numeric" autocomplete="cc-number" placeholder="Card number"><input id="e" aria-label="Expiry date" inputmode="numeric" autocomplete="cc-exp" placeholder="MM / YY"><input id="c" aria-label="Security code" inputmode="numeric" autocomplete="cc-csc" placeholder="CVC"></div><p id="no" role="alert"></p></div>`;
const oneBoxCss = (fill: string, edge: string) => `
#box{display:flex;flex-wrap:wrap;padding:0 6px;border:1.5px solid ${edge};border-radius:14px;background:${fill}}
body{padding:2px 4px}#all b{display:block;margin-bottom:6px;font-weight:700;font-size:14.5px}#no{margin:6px 0 0;font-size:14.5px}#no:empty{display:none}#box input{flex:1 1 58px;width:0;min-width:58px;padding:0 5px;font-weight:500;border:0;border-radius:10px;background:transparent}#box #n{flex:4 1 150px}#box #e{min-width:72px}
#box input:focus{outline-offset:-3px}#box[data-bad]{border-color:#e5484d}
`;

/**
 * One frame. `part` and `color` are checked by the controller, `webOrigin` is ours, so nothing here
 * comes from a visitor. Frames on one address read each other: the hidden controller collects the
 * card boxes and makes the calls; the page only ever talks to the controller.
 */
export function mockFrameHtml({
  part,
  color,
  fill,
  text,
  edge,
  webOrigin,
}: {
  part: MockFramePart;
  color: string;
  /** The page's own colours, as the partner takes them; light boxes when not given. Frames are clear. */
  fill: string | undefined;
  text: string;
  edge: string;
  webOrigin: string;
}): string {
  const field = FIELD[part];
  const body = field
    ? `<label for="v">${field.label}</label><input id="v" inputmode="numeric" autocomplete="${field.autocomplete}" placeholder="${field.hint}">`
    : part === 'verification'
      ? `<form id="f" hidden><label for="v" id="l"></label><input id="v" inputmode="numeric" autocomplete="one-time-code"><button>Continue</button></form>`
      : part === 'card'
        ? ONE_BOX
        : '';
  const script =
    part === 'controller'
      ? CONTROLLER.replace('__WEB__', JSON.stringify(webOrigin))
      : part === 'verification'
        ? VERIFICATION
        : part === 'card'
          ? CARD.replace('__WEB__', JSON.stringify(webOrigin))
          : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${field?.label ?? (part === 'card' ? 'Card' : 'Payment')}</title><style>
*{box-sizing:border-box}html,body{margin:0;background:transparent}body{font:600 16px/1.3 system-ui,sans-serif;color:${text};padding:2px}
label{display:block;margin-bottom:6px;font-weight:700;font-size:14px;background:${fill ?? 'transparent'}}
input{width:100%;height:45px;padding:0 14px;border:1.5px solid ${edge};border-radius:14px;background:${fill ?? '#ffffff'};color:${text};font:inherit}
input::placeholder{color:${edge};opacity:1}input:focus{outline:3px solid ${color};outline-offset:-1px}
button{width:100%;height:48px;margin-top:12px;border:0;border-radius:14px;background:${text};color:${fill ?? '#ffffff'};font:inherit;font-weight:700}
${part === 'card' ? oneBoxCss(fill ?? '#ffffff', edge) : ''}</style></head><body>${body}${script ? `<script>${script}</script>` : ''}</body></html>`;
}

const VERIFICATION = `
var form = document.getElementById('f'), input = document.getElementById('v'), label = document.getElementById('l');
window.ask = function (type, done) {
  label.textContent = type === 'pin' ? 'Card PIN' : 'One-time code';
  input.type = type === 'pin' ? 'password' : 'text';
  input.value = ''; form.hidden = false;
  form.onsubmit = function (event) { event.preventDefault(); if (/^\\d{4,8}$/.test(input.value)) { form.hidden = true; done(input.value); } };
};`;

/** It tells the page how tall it is, as the partner's does; never what is typed in it. */
const CARD = `
var box = document.getElementById('box'), all = document.getElementById('all');
window.bad = function (on) { if (on) box.setAttribute('data-bad', ''); else box.removeAttribute('data-bad'); };
window.no = function (why) { document.getElementById('no').textContent = why; };
box.oninput = function () { bad(false); no(''); };
new ResizeObserver(function () { parent.postMessage({ pretend: 'height', height: Math.ceil(all.getBoundingClientRect().height) + 4 }, __WEB__); }).observe(all);`;

const CONTROLLER = `
var WEB = __WEB__, DECLINED = ${JSON.stringify(DECLINED)};
function part(name) {
  for (var i = 0; i < parent.length; i++) {
    try { if (parent[i].location.search.indexOf('part=' + name) > -1) return parent[i]; } catch (e) { /* another site's frame */ }
  }
  return null;
}
/* The one box for dollars, when the page has it. */
function one() { return part('card&'); }
var IN = { cardNumber: 'n', cardExpiry: 'e', cardCvc: 'c' };
function value(name) { var o = one(); if (o) return o.document.getElementById(IN[name]).value.replace(/\\D/g, ''); var f = part(name); return f ? f.document.getElementById('v').value.replace(/\\D/g, '') : ''; }
/* Only what the card does leaves this frame, never its number. */
function card() {
  var n = value('cardNumber');
  if (n.length < 12 || value('cardExpiry').length < 4 || value('cardCvc').length < 3) { var o = one(); if (o) o.bad(true); return null; }
  return { '0002': 'declined', '0101': 'pin', '3184': 'otp' }[n.slice(-4)] || 'ok';
}
function empty(why) { var o = one(); if (o) { Object.keys(IN).forEach(function (p) { o.document.getElementById(IN[p]).value = ''; }); o.no(why); } ['cardNumber', 'cardExpiry', 'cardCvc'].forEach(function (p) { var f = part(p); if (f) f.document.getElementById('v').value = ''; }); }
function post(action, body) {
  return fetch('/v1/mock-provider/browser/' + action, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error('refused'); return j.data; }); });
}
function tell(message) { parent.postMessage(message, WEB); }
var actions = {
  card: function () { return Promise.resolve({ card: card() }); },
  read: function (d) { return post('read', d); },
  email: function (d) { return post('email', d); },
  cancel: function (d) { return post('cancel', d); },
  confirm: function (d) {
    return post('confirm', d).then(function (r) {
      if (r.result === 'declined') empty(DECLINED);
      if (r.result === 'pin' || r.result === 'otp') {
        var f = part('verification');
        if (f) f.ask(r.result, function (code) {
          tell({ pretend: 'event', result: 'checking' });
          post('verify', { secret: d.secret, code: code }).then(function (v) { if (v.result === 'declined') empty(DECLINED); tell({ pretend: 'event', result: v.result }); }, function () { tell({ pretend: 'event', result: 'error' }); });
        });
      }
      return r;
    });
  }
};
addEventListener('message', function (event) {
  if (event.source !== parent || event.origin !== WEB || !actions[event.data.action]) return;
  var id = event.data.id;
  actions[event.data.action](event.data.data).then(function (result) { tell({ pretend: 'answer', id: id, result: result }); }, function () { tell({ pretend: 'answer', id: id, error: true }); });
});
tell({ pretend: 'ready' });`;

/** The script itself: `window.Bachs().initCheckout({ clientSecret, appearance })`, as the partner's. */
export const mockPaymentScript = `(function () {
'use strict';
var ORIGIN = new URL(document.currentScript.src).origin;
var MISSING = 'Complete the payment details first';
var DECLINED = ${JSON.stringify(DECLINED)};
var TITLES = { card: 'Card', cardNumber: 'Card number', cardExpiry: 'Expiry date', cardCvc: 'Security code', verification: 'Your bank’s step', controller: 'Payment' };
function frame(part, look) {
  var vars = look.variables || {}, fill = ((look.rules || {})['.Input'] || {}).backgroundColor;
  var f = document.createElement('iframe');
  f.src = ORIGIN + '/v1/mock-provider/browser/frame?part=' + part + '&color=' + encodeURIComponent(vars.colorPrimary || '#7a32f9');
  if (fill) f.src += '&fill=' + encodeURIComponent(fill) + '&text=' + encodeURIComponent(vars.colorText) + '&edge=' + encodeURIComponent(vars.colorTextPlaceholder);
  f.title = TITLES[part];
  f.style.cssText = 'display:block;width:100%;border:0;height:' + (part === 'verification' ? 0 : part === 'card' ? 78 : 73) + 'px';
  return f;
}
function initCheckout(options) {
  var secret = options.clientSecret, look = options.appearance || {};
  var handlers = {}, waiting = {}, next = 1, bankFrame = null, timer = null, done = false;
  var state = { email: null, method: null, currency: null, instructions: null, verification: null };
  var controller = frame('controller', look);
  controller.style.cssText = 'display:none';
  controller.tabIndex = -1;
  controller.setAttribute('aria-hidden', 'true');
  function emit(type, detail) { (handlers[type] || []).slice().forEach(function (h) { h(detail); }); }
  function changed() { emit('change', { email: state.email, method: state.method, instructions: state.instructions, verification: state.verification }); }
  function call(action, data) {
    return new Promise(function (resolve, reject) {
      var id = next++;
      waiting[id] = { resolve: resolve, reject: reject };
      controller.contentWindow.postMessage({ id: id, action: action, data: Object.assign({ secret: secret }, data) }, ORIGIN);
    });
  }
  function ask(type) {
    state.verification = type ? { type: type } : null;
    if (bankFrame) bankFrame.style.height = type ? '142px' : '0px';
    changed();
  }
  function succeed() {
    if (done) return;
    done = true; clearInterval(timer); state.instructions = null; state.verification = null;
    emit('succeeded', { status: 'succeeded' });
  }
  function decline() { ask(null); emit('failed', { error: { message: DECLINED } }); }
  function watch() {
    clearInterval(timer);
    timer = setInterval(function () { call('read').then(function (p) { if (p.status === 'succeeded') succeed(); }, function () {}); }, 1000);
  }
  var ready = new Promise(function (resolve) {
    addEventListener('message', function (event) {
      if (event.origin !== ORIGIN || event.source !== controller.contentWindow) return;
      var m = event.data;
      if (m.pretend === 'ready') return resolve();
      if (m.pretend === 'event') {
        if (m.result === 'checking') { ask(null); emit('processing', {}); }
        else if (m.result === 'succeeded') succeed();
        else if (m.result === 'declined') decline();
        else emit('error', { error: { message: 'Something went wrong' } });
        return;
      }
      var w = waiting[m.id]; delete waiting[m.id];
      if (w) { if (m.error) w.reject(new Error('The payment could not be read')); else w.resolve(m.result); }
    });
  });
  document.body.appendChild(controller);
  return ready.then(function () { return call('read'); }).then(function (payment) {
    state.email = payment.email; state.instructions = payment.instructions;
    if (payment.instructions) { state.method = 'bank_transfer'; state.currency = 'NGN'; watch(); }
    if (payment.status === 'succeeded') setTimeout(succeed, 0);
    var checkout = {
      paymentMethods: payment.paymentMethods,
      on: function (type, handler) { (handlers[type] = handlers[type] || []).push(handler); },
      create: function (part, own) {
        var f = frame(part, look);
        if (part === 'verification') bankFrame = f;
        if (part === 'card') addEventListener('message', function (event) {
          if (event.origin === ORIGIN && event.source === f.contentWindow && event.data.pretend === 'height') f.style.height = Number(event.data.height) + 'px';
        });
        return {
          mount: function (target) {
            return new Promise(function (resolve) {
              f.onload = function () { resolve(); };
              (typeof target === 'string' ? document.querySelector(target) : target).appendChild(f);
            });
          },
          destroy: function () { f.remove(); }
        };
      },
      updateCurrency: function (currency) { state.currency = currency; changed(); return Promise.resolve(); },
      updatePaymentMethod: function (method) {
        if (!state.currency) return Promise.reject(new Error('Choose a currency first'));
        if (state.instructions && method !== 'bank_transfer') return Promise.reject(new Error('Cancel the payment first'));
        state.method = method; changed(); return Promise.resolve();
      },
      updateEmail: function (email) {
        if (state.email) return Promise.reject(new Error('The email can’t be changed'));
        return call('email', { email: email }).then(function () { state.email = email; changed(); });
      },
      confirm: function () {
        var missing = { error: { message: MISSING } };
        if (done || !state.email || !state.method) return Promise.resolve(missing);
        return (state.method === 'card' ? call('card') : Promise.resolve({})).then(function (c) {
          if (state.method === 'card' && !c.card) return missing;
          emit('processing', {});
          return call('confirm', state.method === 'card' ? { method: 'card', card: c.card } : { method: 'bank_transfer' }).then(function (r) {
            if (r.result === 'transfer') { state.instructions = r.instructions; changed(); watch(); return { status: 'requires_action', instructions: r.instructions }; }
            if (r.result === 'declined') { decline(); return { error: { message: DECLINED } }; }
            if (r.result === 'pin' || r.result === 'otp') { ask(r.result); return { status: 'requires_action' }; }
            succeed();
            return { paymentIntent: { status: 'succeeded' } };
          });
        });
      },
      cancelPayment: function () {
        return call('cancel').then(function (r) {
          if (r.cancelled) { clearInterval(timer); state.instructions = null; changed(); }
          return r.cancelled;
        });
      }
    };
    ['email', 'method', 'instructions', 'verification'].forEach(function (name) {
      Object.defineProperty(checkout, name, { get: function () { return state[name]; } });
    });
    return checkout;
  });
}
window.Bachs = function () { return { initCheckout: initCheckout }; };
})();
`;
