import type { TurnstileApi } from '@/lib/sign-in-check/turnstile';
import { TURNSTILE_ORIGIN } from '@/lib/sign-in-check/turnstile';

/** What the check's page says back: its script is there or not, or one of the widget's own callbacks. */
export type CheckSays =
  | { kind: 'ready' }
  | { kind: 'blocked' }
  | { kind: 'event'; id: string; name: string; value: string };

/** A page with only the check in it. Its script comes from Cloudflare's exact address, as they require. */
export const CHECK_PAGE = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;background:transparent}body{display:grid;place-items:center;min-height:70px}</style>
</head><body><div id="place"></div><script>
var drawn = {};
function say(what) { window.ReactNativeWebView.postMessage(JSON.stringify(what)); }
function draw(id, options, names) {
  names.forEach(function (name) {
    options[name] = function (value) {
      say({ kind: 'event', id: id, name: name, value: value === undefined ? '' : String(value) });
      return true;
    };
  });
  try { drawn[id] = window.turnstile.render('#place', options); }
  catch (error) { say({ kind: 'event', id: id, name: 'error-callback', value: '110100' }); }
}
function undraw(id) {
  if (drawn[id] !== undefined) window.turnstile.remove(drawn[id]);
  delete drawn[id];
}
</script>
<script src="${TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit" onload="say({ kind: 'ready' })" onerror="say({ kind: 'blocked' })"></script>
</body></html>`;

export function checkSays(message: string): CheckSays | null {
  try {
    const said = JSON.parse(message) as CheckSays;
    return ['ready', 'blocked', 'event'].includes(said.kind) ? said : null;
  } catch {
    return null;
  }
}

/** The widget's own two calls, passed to the page, and its callbacks passed back. */
export function checkBridge(): {
  api: TurnstileApi<null>;
  /** The page as it is drawn, and null as it goes. */
  attach: (page: { injectJavaScript: (script: string) => void } | null) => void;
  heard: (event: { id: string; name: string; value: string }) => void;
} {
  const asked = new Map<string, Record<string, unknown>>();
  let page: Parameters<ReturnType<typeof checkBridge>['attach']>[0] = null;
  const run = (script: string) => page?.injectJavaScript(script);
  let count = 0;
  return {
    attach(next) {
      page = next;
    },
    api: {
      render(_host, options) {
        const id = `check-${++count}`;
        asked.set(id, options);
        const names = Object.keys(options).filter(
          (name) => typeof options[name] === 'function',
        );
        const plain = Object.fromEntries(
          Object.entries(options).filter(([name]) => !names.includes(name)),
        );
        run(
          `draw(${[id, plain, names].map((part) => JSON.stringify(part)).join(',')}); true;`,
        );
        return id;
      },
      remove(id) {
        asked.delete(id);
        run(`undraw(${JSON.stringify(id)}); true;`);
      },
    },
    heard({ id, name, value }) {
      const call = asked.get(id)?.[name];
      if (typeof call === 'function') (call as (value: string) => void)(value);
    },
  };
}
