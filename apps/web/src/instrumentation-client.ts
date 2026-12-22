import { deferSentry } from '@/lib/deferred-sentry';
import { isQuietPath } from '@/lib/quiet-path';
import { sentryOptions } from '@/lib/sentry-options';

// The tip button's frame (/embed/…, public API step 7) loads no reporter, and nor does TipMe's
// own payment page: they send nothing.
const dsn = isQuietPath(window.location.pathname)
  ? undefined
  : process.env.NEXT_PUBLIC_SENTRY_DSN;
const sentry = dsn
  ? deferSentry(() =>
      import('@sentry/nextjs').then((client) => {
        client.init(sentryOptions(dsn, client));
        return client;
      }),
    )
  : undefined;

export const onRouterTransitionStart: typeof import('@sentry/nextjs').captureRouterTransitionStart =
  (...args) => sentry?.onRouterTransitionStart(...args);
