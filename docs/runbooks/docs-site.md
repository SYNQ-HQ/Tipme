# Developer docs site (docs.usetipme.xyz)

The developer docs (`apps/docs`, Fumadocs) are a static export: plain files, no running process. The edge Caddy serves them from `/srv/tipme-edge/docs/current` (`deploy/edge/Caddyfile`, the `DOCS_HOST` site). Spec: `docs/superpowers/specs/2026-12-16-public-api-design.md`, "Docs site".

## Once, before the first deploy (owner)

Done in December 2026: the site is live. Kept for a new server.

1. **DNS:** an `A` record (and `AAAA` if the server has IPv6) for `docs.usetipme.xyz` pointing at the app server, the same address as `usetipme.xyz`. Caddy requests the certificate itself once the record resolves; before that it retries and backs off, and the other sites are unaffected.
2. **Docs folder and edge mount:** the next production deploy copies the new `compose.edge.yml` to the server but does not apply it (that restarts the edge, a few seconds in which staging and production don't answer); its notice prints the command. Everything here runs as **`tipme-prod`**, the production SSH user that owns `/srv/tipme-edge` (`production.md` §3). It has no sudo and needs none. Other users, `deploy` included, can't enter the folder. Check the new file has arrived (it prints 1 or more):

   ```bash
   cd /srv/tipme-edge && grep -c docs incoming/compose.edge.yml
   ```

   Then, at a quiet moment, create the docs folder (as `tipme-prod`, so it owns it; if Docker creates it, it is root's and the Deploy docs workflow can't write there) and apply the file:

   ```bash
   cd /srv/tipme-edge && mkdir -p /srv/tipme-edge/docs/releases && cp incoming/compose.edge.yml compose.edge.yml && docker compose -p tipme-edge -f /srv/tipme-edge/compose.edge.yml up -d
   ```

   Running it before a production ship has delivered the new `compose.edge.yml` restarts the edge for nothing.

3. **Host (optional):** `DOCS_HOST` in `/srv/tipme-edge/edge.env` changes the host; without it the site answers on `docs.usetipme.xyz`. The edge reads `edge.env` only when its container is created, so setting or changing `DOCS_HOST` needs the edge recreated (`docker compose -p tipme-edge -f /srv/tipme-edge/compose.edge.yml up -d`); a Caddy reload alone keeps the old host.

## Deploy

Actions → **Deploy docs** → Run workflow (from `main`; waits for the production environment's approval). It builds and tests `apps/docs`, then `deploy/scripts/ship-docs.sh` unpacks the files into `/srv/tipme-edge/docs/releases/<version>` and switches `current` to them. Nothing restarts. Running it again for the version already serving changes nothing. If `/srv/tipme-edge/docs` isn't writable by `tipme-prod`, it stops and prints the command to fix that.

**Deploy it after a production release that changes the developer API, the tip button or a guide.** A production deploy doesn't include the docs, so until this runs the site shows the last version built.

It also runs every hour to check whether What's new changed, and then waits for the same approval: `docs/runbooks/docs-whats-new.md`.

## Tests

`pnpm --filter @tipme/docs build && pnpm --filter @tipme/docs test`. They hold the pages to the code: every error code, limit and example field, the tip button's integrity hash, and that no page types in a fee, a price or a minimum. A screen that has two names while `dashboard_redesign` is off for most people is given both, as "**Button & links** (**Tip button** in some dashboards)"; when the old dashboard goes, remove the old name there and in `apps/docs/test/content.test.mjs`.

## Go back

On the server, point `current` at an earlier release (the last 3 are kept):

```bash
cd /srv/tipme-edge/docs && ls -1t releases && ln -sfn releases/<version> current.tmp && mv -Tf current.tmp current
```

## The API reference

The reference is generated at build time from the public API's own file, `docs/api/public-openapi.json` (`pnpm api:public-openapi`), set in `apps/docs/lib/openapi-source.mjs`. `apps/docs/lib/public-document.mjs` adds what people need and the generated file leaves out: the public host, a plain title and description per route (the API file's own words win when it has them), and only the `/v1` routes. A new route shows up on the next docs build; give it words in `OPERATION_TEXT` there, or it is titled by its method and path.
