import {
  PREVIEW_READY,
  PREVIEW_SHOWN,
  isPreviewMessage,
  type PreviewMessage,
} from '@/app/studio-preview/preview-message';
import { WEB_ORIGIN } from '~/native/config';

/**
 * The website's own preview page (/studio-preview) in the app. It takes messages only from its parent
 * window at its own address, and a page that is not framed is its own parent: so what the app has to say
 * is posted by the page to itself, and its answers are handed on by a listener the app puts in it. The
 * page's checks are not touched, and the same two are made here: this address, and nothing but its words.
 */
const PATH = '/studio-preview';
export const PREVIEW_URL = `${WEB_ORIGIN}${PATH}`;
const HERE = `location.origin === ${JSON.stringify(WEB_ORIGIN)} && location.pathname === ${JSON.stringify(PATH)}`;

/** Put in the page before its own code runs, so its "ready" is not missed. */
export const LISTEN = `(function () {
  if (!(${HERE})) return;
  window.addEventListener('message', function (event) {
    if (event.source !== window || event.origin !== location.origin) return;
    var type = event.data && event.data.type;
    if (type !== ${JSON.stringify(PREVIEW_READY)} && type !== ${JSON.stringify(PREVIEW_SHOWN)}) return;
    window.ReactNativeWebView.postMessage(JSON.stringify(event.data));
  });
})();
true;`;

/**
 * For a preview that is a strip of the page: drawn smaller, so the name and the amounts are in sight under
 * the cover, and without the Tip bar a page pins to the foot of the phone, which would cover them (nothing is
 * pressed here). A sheet of its own, which the page's rules on written styles allow.
 */
export const LOW = `(function () {
  if (!(${HERE})) return;
  var sheet = new CSSStyleSheet();
  sheet.insertRule('html { zoom: 0.65; }');
  sheet.insertRule('.tip-bar, .studio-barname { display: none !important; }');
  document.adoptedStyleSheets = [].concat(document.adoptedStyleSheets, sheet);
})();
true;`;

/** The script that has the page post `message` to itself. */
export function telling(message: PreviewMessage): string {
  // Two characters JSON allows and a script's own line does not.
  const text = JSON.stringify(message)
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  return `if (${HERE}) window.postMessage(${text}, location.origin); true;`;
}

/** Whether the frame may go to this address: the preview page and nowhere else. */
export const staysOnPreview = (url: string): boolean =>
  url === PREVIEW_URL ||
  url.startsWith(`${PREVIEW_URL}?`) ||
  url.startsWith(`${PREVIEW_URL}#`);

/** What the page said, or null when it isn't that page or isn't one of its two answers. */
export function heardFrom(
  url: string,
  data: string,
): Extract<
  PreviewMessage,
  { type: typeof PREVIEW_READY | typeof PREVIEW_SHOWN }
> | null {
  if (!staysOnPreview(url)) return null;
  let message: unknown;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isPreviewMessage(message)) return null;
  return message.type === PREVIEW_READY || message.type === PREVIEW_SHOWN
    ? message
    : null;
}
