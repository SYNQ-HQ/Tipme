# Runbook: IndexNow

**When:** turning IndexNow on, checking that it works, rotating its key, or reading a deploy's IndexNow step.

IndexNow lets a site tell search engines (Bing, Yandex, Seznam, Naver and others that take part) which pages changed, so they recrawl them sooner. Google does not use it; it still reads `sitemap.xml`.

How it works here:

- **The key file.** The website serves `https://www.<domain>/<key>.txt`, whose body is the key, as `text/plain`. The proxy serves it (`apps/web/src/proxy.ts`, `apps/web/src/lib/indexnow.ts`) only when all of these hold: indexing is on (`SITE_INDEXING=on` and no preview password), the image has a valid key, the request is a GET or HEAD, and the name is exactly the key. Any other `.txt` name, case or path gets the normal not-found page, so nobody can tell from outside whether a key is set.
- **The ping.** After every production deploy whose deploy step succeeded, the step **IndexNow: tell search engines** runs `scripts/indexnow-ping.mjs`. It reads the key file from the live site (if it does not answer with the key: it notes "IndexNow skipped" and stops), reads `sitemap.xml`, and sends its URLs to `https://api.indexnow.org/indexnow`, which shares them with every engine that takes part.
- **What gets pinged.** Only the sitemap's URLs: the marketing pages (`/`, `/for-creators`, `/pro`, `/for-businesses`, `/careers`) and each open role (`/careers/<role>`). Profiles, business pages (the owners' own, not the `/for-businesses` marketing page), giving pages, campaign pages, tip pages, receipts and Studio are noindex and never in the sitemap, so they are never sent. Each deploy resends the same few pages; deploys are started by hand, so the volume is tiny.
- **Failures never break a deploy.** The step is `continue-on-error` with a 2-minute limit. It runs whenever the deploy step succeeded, even if the release check after it failed: the new version is serving either way, and the step only sends the pages the live site lists (the same rule as the changelog step). Each request has a 10 s timeout. The IndexNow request (not the two reads of the site) is tried once more after 2 s, or the endpoint's `Retry-After` (at most 30 s), if it ended in a network error, timeout, 5xx or 429. A refusal (400, 403, 422) is final. The step logs counts and statuses only, never anything about users.
- **Staging never gets a key**, so it never serves a key file and is never pinged. Staging is never indexed anyway.

## Precondition: indexing must be on

IndexNow does nothing while `PRODUCTION_SITE_INDEXING` is not `on`: the key file is not served and the step notes "IndexNow skipped". The same happens before launch while the launch gate is on: the gate answers every address, the key file's too, with the coming-soon page, and the key file is deliberately not exempt from it. During the pilot it stays unset (`production.md`, and the indexing decision in `docs/00-DECISIONS.md`). Setting the key early is harmless.

## Turning it on

1. **Make a key.** `openssl rand -hex 16` gives 32 letters and digits. A key must be 8 to 128 characters of `a-z`, `A-Z`, `0-9` and `-`; anything else switches IndexNow off.
2. **Set it in GitHub.** Settings → Secrets and variables → Actions → **Variables** → New repository variable: `PRODUCTION_INDEXNOW_KEY` = the key. It is a repository variable, like the other `PRODUCTION_*` website settings, not a secret: the key is public by design (anyone can read the key file), and it only proves that pings for this site come from whoever controls the site.
3. **Deploy production.** The key is baked into the website's image (`deploy/web.Dockerfile`), so it takes effect on the next deploy.

## Checking it

- `curl -i https://www.usetipme.xyz/<key>.txt` answers `200`, `content-type: text/plain; charset=utf-8`, and the key as the body. With indexing off it answers the normal `404` page.
- The deploy's **IndexNow: tell search engines** step, and its job summary, say "IndexNow: sent N URLs from the sitemap (answered 200)" (or 202, which also means accepted).
- In Bing Webmaster Tools, add and verify the site, then open **IndexNow**: the submitted URLs appear there, usually within a day.

What the step's messages mean:

| Message                                                      | Meaning                                                                                                                                                               |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IndexNow not set up`                                        | `PRODUCTION_INDEXNOW_KEY` or `PRODUCTION_SITE_URL` is blank, or the key is not valid. Nothing sent.                                                                   |
| `IndexNow skipped: the key file did not answer with the key` | The key file did not answer with the key: indexing is off, the key is unset or wrong, or the launch gate is still on (it answers the coming-soon page). Nothing sent. |
| `IndexNow skipped: the sitemap lists no URL`                 | Nothing to send.                                                                                                                                                      |
| `IndexNow ping failed: IndexNow answered 403`                | The engine could not verify the key: check the `curl` above.                                                                                                          |
| `IndexNow ping failed: IndexNow answered 422`                | A URL is not on the key's host, or the key is not valid.                                                                                                              |
| `IndexNow ping failed: IndexNow answered 429`                | Too many requests, even after one retry. The next deploy sends them again.                                                                                            |
| `IndexNow: could not read the site`                          | The live site did not answer (network error or timeout) while reading the key file or the sitemap; the release check usually says why. Exits 1, nothing sent.         |
| `IndexNow: the sitemap answered <status>`                    | The sitemap did not answer 200. Exits 1, nothing sent.                                                                                                                |
| `IndexNow ping failed: IndexNow answered 400`                | The request was malformed. This is a bug: report it.                                                                                                                  |
| `IndexNow ping failed: network error` or `timed out`         | The IndexNow endpoint was unreachable, even after one retry. The next deploy sends the pages again.                                                                   |

## Rotating the key

Set a new value for `PRODUCTION_INDEXNOW_KEY` and deploy production. The old key file answers `404` as soon as the new website serves. To switch IndexNow off, delete the variable and deploy.

## Not built yet

User pages (profiles, business, giving) are noindex today, so nothing pings when someone publishes, renames, resets or goes live. If they ever become indexable, those events would need their own pings (and removals), through the worker's existing revalidation jobs.
