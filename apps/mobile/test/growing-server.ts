/** The made-up server behind the screens, with some answers of the test's own; keeps what was sent. */
export function stubServer() {
  const plain = globalThis.fetch;
  const server = {
    sent: [] as { url: string; body: unknown }[],
    /** By method and path: 'GET /v1/me/pro'. */
    answers: {} as Record<string, () => Promise<Response> | Response>,
  };
  beforeEach(() => {
    server.sent = [];
    server.answers = {};
    globalThis.fetch = ((url: string, init?: RequestInit) => {
      const path = String(url).replace(/^https:\/\/[^/]+/, '');
      const method = init?.method ?? 'GET';
      if (method !== 'GET')
        server.sent.push({
          url: path,
          // A picture is sent as it is.
          body:
            typeof init?.body === 'string'
              ? JSON.parse(init.body)
              : (init?.body ?? null),
        });
      const own = server.answers[`${method} ${path}`];
      return own ? Promise.resolve(own()) : plain(url, init);
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = plain;
  });
  return server;
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
export const refused = (code: string, status = 500) =>
  json({ error: { code, message: code } }, status);
