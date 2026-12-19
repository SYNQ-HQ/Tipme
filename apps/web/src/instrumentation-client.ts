import { deferSentry } from '@/lib/deferred-sentry';
import { isEmbedPath } from '@/lib/embed/embed-path';
import { sentryOptions } from '@/lib/sentry-options';

// The tip button's frame (/embed/…, public API step 7) loads no reporter: it sends nothing.
const dsn = isEmbedPath(window.location.pathname)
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
