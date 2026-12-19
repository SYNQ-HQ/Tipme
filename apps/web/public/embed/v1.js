/* TipMe tip button, version 1 (public API step 7).

   FROZEN. Once merged this file never changes: its SHA-384 is the integrity hash in every snippet,
   so a changed byte would stop every button. A change ships as /embed/v2.js; this file stays served.

   It turns each <a data-tipme="handle"> on the page into the classic button or the small badge
   (drawn in a shadow root; nothing is asked of TipMe until a tap), or swaps it for a frame of
   /embed/<handle> for the inline card. A tap opens the normal TipMe tip page: a popup on a
   computer, else a new tab. Payment never happens on this page. The script keeps nothing on the
   device, sends nothing anywhere and sets one global, the double-load guard. Without scripts the
   snippet stays a plain link to the tip page. */
(function () {
  'use strict';
  if (window.__tipmeEmbed) return;
  window.__tipmeEmbed = 1;

  var ORIGIN = 'https://usetipme.xyz';
  // Links go back to the site this file came from (a staging snippet opens staging), else TipMe.
  var me = document.currentScript;
  var base =
    me && /^https?:\/\/[^/?#]+\/embed\/v1\.js([?#]|$)/.test(me.src)
      ? me.src.replace(/^(https?:\/\/[^/?#]+).*$/, '$1')
      : ORIGIN;

  var HANDLE = /^[a-z0-9_]{3,30}$/;
  var TAG = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
  var NAIRA = /^[1-9][0-9]{0,8}$/;
  var HEART =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.1 5.3 3 1.7-1.9 3.2-3 5.3-3 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z"/></svg>';
  // The board's .tmb (button) and .tmg (badge). Purple and black carry a white ring, white a
  // black one, so each reads on any background. No font is downloaded.
  var CSS =
    ':host{display:inline-flex}' +
    '.b,.g{display:inline-flex;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;' +
    'font-family:Manrope,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;white-space:nowrap;' +
    'background:#7A32F9;color:#fff;box-shadow:0 0 0 2px #fff;cursor:pointer}' +
    '.b{height:48px;padding:0 24px;border-radius:999px;font-weight:700;font-size:16px;letter-spacing:-.01em}' +
    '.g{height:44px;padding:0 14px;border-radius:12px;font-weight:700;font-size:14px}' +
    '.k{background:#0b0b0b}.w{background:#fff;color:#0b0b0b;box-shadow:inset 0 0 0 2px #0b0b0b}' +
    'svg{width:18px;height:18px;fill:currentColor}.m{font-weight:800;letter-spacing:-.03em}.m span{opacity:.82}';
  var COLOURS = { purple: '', black: ' k', white: ' w' };

  function attr(a, name) {
    return (a.getAttribute(name) || '').trim();
  }

  // A tag as the tip page keeps it: lower case ("Menu" is "menu"), or '' when it breaks the rule.
  function tagOf(a) {
    var tag = attr(a, 'data-src').toLowerCase();
    return TAG.test(tag) ? tag : '';
  }

  // The tip page, with the snippet's starting amount and source tag and nothing else.
  function tipUrl(handle, amount, tag) {
    var q = [];
    if (NAIRA.test(amount)) q.push('amount=' + amount);
    if (tag) q.push('src=' + tag);
    return base + '/@' + handle + (q.length ? '?' + q.join('&') : '');
  }

  // Popup on a computer; a new tab on a phone or when the popup is blocked. The tab keeps
  // window.opener (rel="opener"), so the receipt can send tipme:paid back.
  function open(e) {
    if (
      e.defaultPrevented ||
      e.button ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    )
      return;
    if (!(window.matchMedia && window.matchMedia('(pointer: fine)').matches))
      return;
    if (window.open(this.href, 'tipme-tip', 'popup,width=480,height=780'))
      e.preventDefault();
  }

  // The inline card: a frame of /embed/<handle>, so the name and photo come from TipMe.
  function card(a, handle) {
    var q = ['style=card'];
    var amounts = attr(a, 'data-amounts')
      .split(',')
      .filter(function (n) {
        return NAIRA.test(n);
      })
      .slice(0, 6);
    if (amounts.length) q.push('amounts=' + amounts.join(','));
    if (tagOf(a)) q.push('src=' + tagOf(a));
    if (attr(a, 'data-theme') === 'dark') q.push('theme=dark');
    var f = document.createElement('iframe');
    f.src = base + '/embed/' + handle + '?' + q.join('&');
    f.title = (
      a.textContent.replace(/\s+/g, ' ').trim() ||
      'Tip @' + handle + ' on TipMe'
    ).slice(0, 80);
    f.loading = 'lazy';
    f.setAttribute(
      'sandbox',
      'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin',
    );
    // Amounts sit 3 to a row: one row up to 3, two past it. With none named the page's own
    // presets show: up to 4 on a Pro page.
    f.style.cssText =
      'border:0;width:100%;max-width:380px;height:' +
      (amounts.length && amounts.length <= 3 ? 330 : 390) +
      'px';
    a.parentNode.replaceChild(f, a);
  }

  function upgrade(a) {
    var handle = attr(a, 'data-tipme');
    if (
      a.hasAttribute('data-tipme-on') ||
      !HANDLE.test(handle) ||
      !a.parentNode
    )
      return;
    a.setAttribute('data-tipme-on', '');
    var style = attr(a, 'data-style');
    if (style === 'card') return card(a, handle);
    var host = document.createElement('span');
    if (!host.attachShadow) return;
    var badge = style === 'badge';
    var label = attr(a, 'data-label');
    // Plain words only, as the builder allows: 1 to 30 characters, no markup, no controls.
    if (
      !label ||
      Array.from(label).length > 30 ||
      /[<>{}\\`\u0000-\u001f\u007f]/.test(label)
    )
      label = 'Tip on TipMe';
    var colour = attr(a, 'data-colour');
    colour = Object.prototype.hasOwnProperty.call(COLOURS, colour)
      ? COLOURS[colour]
      : '';
    var root = host.attachShadow({ mode: 'open' });
    root.innerHTML =
      '<style>' +
      CSS +
      '</style><span class="' +
      (badge ? 'g' : 'b') +
      colour +
      '">' +
      HEART +
      (badge
        ? '<span>Tip on <span class="m">tip<span>me</span></span></span>'
        : '<span></span>') +
      '</span>';
    if (badge) a.setAttribute('aria-label', 'Tip ' + handle + ' on TipMe');
    else root.lastChild.lastChild.textContent = label;
    a.href = tipUrl(handle, attr(a, 'data-amount'), tagOf(a));
    a.target = '_blank';
    a.rel = 'opener';
    a.style.display = 'inline-flex';
    a.style.textDecoration = 'none';
    a.style.borderRadius = badge ? '12px' : '999px';
    a.style.outlineOffset = '3px';
    a.textContent = '';
    a.appendChild(host);
    a.addEventListener('click', open);
  }

  function scan() {
    var links = document.querySelectorAll('a[data-tipme]');
    for (var i = 0; i < links.length; i++) upgrade(links[i]);
  }
  scan();
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', scan);
})();
