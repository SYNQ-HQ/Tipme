# Developer docs site (docs.usetipme.xyz)

The developer docs (`apps/docs`, Fumadocs) are a static export: plain files, no running process. The edge Caddy serves them from `/srv/tipme-edge/docs/current` (`deploy/edge/Caddyfile`, the `DOCS_HOST` site). Spec: `docs/superpowers/specs/2026-12-16-public-api-design.md`, "Docs site".

## Once, before the first deploy (owner)

1. **DNS:** an `A` record (and `AAAA` if the server has IPv6) for `docs.usetipme.xyz` pointing at the app server, the same address as `usetipme.xyz`. Caddy requests the certificate itself once the record resolves; before that it retries and backs off, and the other sites are unaffected.
2. **Docs folder and edge mount:** the next production deploy copies the new `compose.edge.yml` to the server but does not apply it (that restarts the edge, a few seconds in which staging and production don't answer); its notice prints the command. Create the docs folder first, owned by the deploy user (the `PRODUCTION_SSH` user, `deploy` below), or Docker creates it as root and the Deploy docs workflow can't write there. Then apply it at a quiet moment, as the edge's owner:

   ```bash
   cd /srv/tipme-edge && sudo mkdir -p /srv/tipme-edge/docs/releases && sudo chown -R deploy /srv/tipme-edge/docs && cp incoming/compose.edge.yml compose.edge.yml && docker compose -p tipme-edge -f /srv/tipme-edge/compose.edge.yml up -d
   ```

3. **Host (optional):** `DOCS_HOST` in `/srv/tipme-edge/edge.env` changes the host; without it the site answers on `docs.usetipme.xyz`. The edge reads `edge.env` only when its container is created, so setting or changing `DOCS_HOST` needs the edge recreated (`docker compose -p tipme-edge -f /srv/tipme-edge/compose.edge.yml up -d`); a Caddy reload alone keeps the old host.

## Deploy

Actions → **Deploy docs** → Run workflow (from `main`; waits for the production environment's approval). It builds and tests `apps/docs`, then `deploy/scripts/ship-docs.sh` unpacks the files into `/srv/tipme-edge/docs/releases/<version>` and switches `current` to them. Nothing restarts. Running it again for the version already serving changes nothing. If `/srv/tipme-edge/docs` isn't writable by the deploy user, it stops and prints the command to fix that.

## Go back

On the server, point `current` at an earlier release (the last 3 are kept):

```bash
cd /srv/tipme-edge/docs && ls -1t releases && ln -sfn releases/<version> current.tmp && mv -Tf current.tmp current
```

## The API reference

The reference is generated at build time from the public API's own file, `docs/api/public-openapi.json` (`pnpm api:public-openapi`), set in `apps/docs/lib/openapi-source.mjs`. `apps/docs/lib/public-document.mjs` adds what people need and the generated file leaves out: the public host, a plain title and description per route (the API file's own words win when it has them), and only the `/v1` routes. A new route shows up on the next docs build; give it words in `OPERATION_TEXT` there, or it is titled by its method and path.
