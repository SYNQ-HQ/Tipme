// Runs before first paint (an inline script, which the CSP allows). ES5 and self-contained: no
// imports, no eval. It mirrors resolveContext, resolveLite and resolveTheme; the test runs it
// against them. On client navigation it does not run, so root-state.ts applies the same state.
// Sets window.tmLite, window.tmContext and, on <html>: .lite, .js, .tm-landing, data-theme,
// data-period, data-special, and .tm-member when the browser's signed-in hint is set (member.ts).
export const LANDING_HEAD_SCRIPT = `(function () {
  var root = document.documentElement;
  var q = new URLSearchParams(location.search);
  var lite = false;
  try {
    var c = navigator.connection || {};
    if (c.saveData) lite = true;
    if (/2g|3g/.test(c.effectiveType || '')) lite = true;
    if ((navigator.deviceMemory || 8) <= 2) lite = true;
    if ((navigator.hardwareConcurrency || 8) <= 4 && matchMedia('(pointer: coarse)').matches) lite = true;
  } catch (e) {}
  if (navigator.webdriver) lite = true;
  if (q.get('lite') === '1') lite = true;
  if (q.get('lite') === '0') lite = false;
  window.tmLite = lite;
  if (lite) root.classList.add('lite');
  var hr = new Date().getHours();
  if (q.has('hour')) hr = Number(q.get('hour')) || 0;
  var period = hr >= 5 && hr < 12 ? 'morning' : hr >= 12 && hr < 17 ? 'afternoon' : hr >= 17 && hr < 21 ? 'evening' : 'night';
  var tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  var lang = String((navigator && navigator.language) || '').toLowerCase();
  var local = 'NGN';
  if (/^Africa\\/Lagos/.test(tz)) local = 'NGN';
  else if (tz === 'Europe/London' || lang === 'en-gb') local = 'GBP';
  else if (/^America\\//.test(tz) || lang === 'en-us') local = 'USD';
  else if (/^Europe\\//.test(tz)) local = 'EUR';
  if (q.has('cur')) local = String(q.get('cur')).toUpperCase();
  if (!/^(NGN|USD|EUR|GBP)$/.test(local)) local = 'NGN';
  var now = new Date(), mo = now.getMonth() + 1, dy = now.getDate();
  if (q.has('date')) { var dd = String(q.get('date')).split('-'); mo = Number(dd[0]); dy = Number(dd[1]); }
  var special = null;
  if ((mo === 12 && dy >= 1) || (mo === 1 && dy <= 6)) special = 'festive';
  else if (mo === 2 && dy === 14) special = 'valentine';
  else if (mo === 10 && dy === 1) special = 'independence';
  if (q.get('date') === 'none') special = null;
  window.tmContext = { period: period, local: local, sym: { NGN: '\\u20A6', USD: '$', EUR: '\\u20AC', GBP: '\\u00A3' }[local], special: special };
  var saved = null;
  try { saved = localStorage.getItem('tm-theme'); } catch (e) {}
  var light = false;
  try { light = matchMedia('(prefers-color-scheme: light)').matches; } catch (e) {}
  var theme = saved === 'light' || saved === 'dark' ? saved : light ? 'light' : 'dark';
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-period', period);
  if (special) root.setAttribute('data-special', special);
  var member = false;
  try { member = localStorage.getItem('tipme:signed-in') === '1'; } catch (e) {}
  if (member) root.classList.add('tm-member');
  root.classList.add('js', 'tm-landing');
})();`;
