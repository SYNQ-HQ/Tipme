# Public API docs site (step 11) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Fumadocs site for `docs.usetipme.xyz` (`apps/docs`), built as static files, in TipMe's brand, with a quick start, honest guide skeletons, an API reference generated from the public OpenAPI file, a "What's new" section and static search, served by the edge Caddy.

**Architecture:** A new workspace app `@tipme/docs` (Next.js 16, `output: 'export'`, `trailingSlash: true`) with fumadocs-core/ui 17, fumadocs-mdx 16 and fumadocs-openapi 13. Pages live at the site root (`/quick-start`, `/guides/...`, `/reference/...`, `/whats-new`), so the API's future `doc_url` (`https://docs.usetipme.xyz/errors#CODE`) can point at a root page. The reference pages are generated at build time by `openapi.staticSource()` from one config value (`OPENAPI_SOURCE`), which points at a placeholder fixture until step 1 lands `docs/api/public-openapi.json`. The edge Caddy serves the export from a read-only mount (`/srv/docs/current`); a hand-run workflow ships a build there. No running process.

**Tech Stack:** Next.js 16.4.6 (the repo's), React 19.3.0, fumadocs-core 17.0.1, fumadocs-ui 17.0.1, fumadocs-mdx 16.1.4, fumadocs-openapi 13.0.0 (all MIT), Tailwind 4.3.3, node:test.

**Spec:** `docs/superpowers/specs/2026-12-16-public-api-design.md` ("Docs site", "Status page", "Build order" steps 11 and 13, owner's decisions 4, 5, 14).

## Global Constraints

- Host: `docs.usetipme.xyz` (owner, 16 Dec 2026). Static export served by Caddy; "No running process."
- Brand: TipMe purple `#7A32F9`, white, black; landing tokens (`--bg #F4F2EE`, `--fg #0b0b0b`, `--sub #45423d`, `--card #ffffff`, `--line rgba(11,11,11,.16)`, `--chip #E8E5DF`, `--pd #5a22cc`; dark: `--bg #0b0b0b`, `--fg #ffffff`, `--sub #c9c6c0`, `--card #171717`, `--line rgba(255,255,255,.16)`, `--chip #262626`, lavender `#b58cff` for purple text on black); Manrope for everything, Inter for ₦ and code-adjacent figures; light and dark. Fonts and logo files are copies of `apps/web`'s (byte-identical), never fetched from a third party, and no import from `apps/web`.
- No "powered by" badge anywhere.
- Never name the payment partner (`bachs`, nor any other provider: paystack, flutterwave, monnify, stripe).
- Never say or imply TipMe is licensed, regulated or approved by a regulator, the partner or legal.
- Never promise anything not built: everything not live is marked "Coming soon"; every page carries a preview notice ("The TipMe API is not open yet…").
- Spec routes in the placeholder: `GET /v1/me`, `GET /v1/pages/{handle}` on `https://open.usetipme.xyz`. Money as integer minor-unit strings plus ISO currency. Errors `{ "error": { "code", "message", "fields", "request_id", "doc_url" } }`.
- The OpenAPI source path is one exported constant; switching to `../../docs/api/public-openapi.json` after step 1 is a one-line change.
- "Try it" is off until test mode exists (step 2): the reference says so; nothing in the page calls the API.
- Don't touch `apps/api`, `packages/contracts`, `packages/database`, the Ops catalogue, `apps/web` behaviour, `docs/00-DECISIONS.md`, `docs/agent/*`, `docs/design/DECISION-LOG.md`, `docs/design/redesign/README.md`.
- Every dependency pinned exact (`.npmrc save-exact=true`) and added to `docs/third-party-component-register.md`.

## Review Focus

1. **A deep link with a trailing slash or without** (`/quick-start` vs `/quick-start/`) must load the page, not a 404: Caddy `try_files {path} {path}/index.html {path}.html`; pinned in the edge test (Task 5).
2. **An unknown path** must answer the site's own 404 page with status 404, not a blank or a directory listing: `handle_errors` + `404.html`; pinned in the edge test (Task 5) and the build test checks `out/404.html` exists (Task 4).
3. **Search on a static host** must work with no server route: the static index file is emitted into `out/` and the build test asserts it contains a guide title (Task 4).
4. **The ship must not be blocked by the new host setting:** a running edge without `DOCS_HOST` must still accept the new Caddyfile (default `docs.usetipme.xyz`); pinned in `scripts/ship-production.test.mjs` (Task 5).
5. **Dark mode with no JavaScript or a first visit** must follow the system setting with readable contrast (purple links on black use lavender `#b58cff`); checked in the screenshots (Task 6) and the theme CSS test asserts the dark primary is `#b58cff` (Task 3).

---

### Task 1: Scaffold `apps/docs` with brand assets and the OpenAPI source value

**Files:**

- Create: `apps/docs/package.json`, `apps/docs/next.config.mjs`, `apps/docs/tsconfig.json`, `apps/docs/postcss.config.mjs`, `apps/docs/eslint.config.mjs`, `apps/docs/turbo.json`, `apps/docs/.gitignore`
- Create: `apps/docs/lib/openapi-source.mjs` (and `.d.mts`), `apps/docs/openapi/public-openapi.json`
- Create (copies): `apps/docs/fonts/{Manrope-Latin.woff2,Inter-400-700.woff2,OFL-Manrope.txt,OFL-Inter.txt}`, `apps/docs/public/brand/{tipme-wordmark-ink.png,tipme-wordmark-accent.png}`, `apps/docs/public/icons/{favicon-32.png,favicon-48.png,apple-touch-icon.png}`
- Test: `apps/docs/test/assets.test.mjs`, `apps/docs/test/openapi-source.test.mjs`

**Interfaces:**

- Produces: `OPENAPI_SOURCE: string` (path relative to `apps/docs`), exported from `lib/openapi-source.mjs`; package `@tipme/docs` with scripts `dev`, `build` (`next build`), `lint` (`eslint`), `typecheck` (`next typegen && tsc --noEmit`), `test` (`node --test test/*.test.mjs`).

- [ ] **Step 1: Write the failing tests**
  - `assets.test.mjs`: for each copied file, `sha256(apps/docs/<copy>) === sha256(apps/web/<original>)` (originals: `apps/web/src/fonts/*`, `apps/web/public/brand/*`, `apps/web/public/icons/*`).
  - `openapi-source.test.mjs`: `OPENAPI_SOURCE` resolves to an existing file; the document is OpenAPI 3.1, server `https://open.usetipme.xyz`, and its operations are exactly `GET /v1/me` and `GET /v1/pages/{handle}`; `/v1/me` declares a bearer security scheme; amounts in examples are strings of digits; it contains no `/bachs|paystack|flutterwave|monnify|stripe/i`.
- [ ] **Step 2:** `node --test apps/docs/test/*.test.mjs` → FAIL (files missing).
- [ ] **Step 3:** Copy the assets; write the fixture (`info.title "TipMe API"`, `info.version "v1-preview"`, `x-placeholder: true`, a description saying it is a placeholder until the public API's own file replaces it); write configs. `next.config.mjs`: `output: 'export'`, `trailingSlash: true`, `images: { unoptimized: true }`, `reactStrictMode: true`, wrapped in `createMDX()`. `turbo.json` extends `//` with build outputs `out/**`, `.next/**`, `!.next/cache/**`.
- [ ] **Step 4:** `pnpm install` (records the lockfile), tests → PASS.
- [ ] **Step 5:** Commit `feat(docs): scaffold the docs app, brand assets and the OpenAPI source`.

### Task 2: Content: quick start, guides, What's new, errors

**Files:**

- Create: `apps/docs/content/docs/{index.mdx,quick-start.mdx,errors.mdx,meta.json}`, `apps/docs/content/docs/guides/{meta.json,button-and-widget.mdx,tip-links-and-qr.mdx,api-keys.mdx,test-mode.mdx,webhooks.mdx,connect-with-tipme.mdx}`, `apps/docs/content/docs/whats-new/{meta.json,index.mdx}`
- Test: `apps/docs/test/content.test.mjs`

**Interfaces:**

- Produces: page slugs `''`, `quick-start`, `errors`, `guides/button-and-widget`, `guides/tip-links-and-qr`, `guides/api-keys`, `guides/test-mode`, `guides/webhooks`, `guides/connect-with-tipme`, `whats-new`.

- [ ] **Step 1: Write the failing test** `content.test.mjs` (source files, no build):
  - every slug above exists with `title` and `description` front matter;
  - every page except `guides/tip-links-and-qr` contains `Coming soon`; `tip-links-and-qr` describes only what exists today (`usetipme.xyz/@handle`, My QR) and marks preset amounts and source tags `Coming soon`;
  - no file matches `/bachs|paystack|flutterwave|monnify|stripe/i`, `/powered by/i`, `/\blicen[cs]ed\b|\bregulated\b|approved by|authori[sz]ed by|\bCBN\b|central bank/i`;
  - the quick start's curl uses a `tm_test_sk_` placeholder, never `tm_live_`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Write the pages. Copy facts only from the spec (key formats, scopes, signature header `TipMe-Signature` with `t=…,v1=…`, PKCE S256, hosts). Sentence case, plain words.
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5:** Commit `docs(docs-site): quick start, guide skeletons, errors and What's new`.

### Task 3: Brand theme, layout, search and reference rendering

**Files:**

- Create: `apps/docs/app/{layout.tsx,global.css,not-found.tsx}`, `apps/docs/app/[[...slug]]/page.tsx`, `apps/docs/app/api/search/route.ts`, `apps/docs/components/{provider.tsx,search.tsx,mdx.tsx,api-page.tsx,wordmark.tsx,preview-notice.tsx}`, `apps/docs/lib/{source.ts,openapi.ts,layout.shared.tsx}`
- Test: `apps/docs/test/theme.test.mjs`

**Interfaces:**

- Consumes: `OPENAPI_SOURCE` (Task 1); content slugs (Task 2).
- Produces: `source` (fumadocs loader, `baseUrl: '/'`, docs + `openapi.staticSource({ baseDir: 'reference' })`); `OpenAPIPage = createOpenAPIPage({ playground: { enabled: false } })`.

- [ ] **Step 1: Write the failing test** `theme.test.mjs`: `global.css` sets `--color-fd-primary: #7a32f9` (light) and `#b58cff` (dark), `--color-fd-background: #f4f2ee` / `#0b0b0b`; `layout.tsx` loads fonts with `next/font/local` from `../fonts/` (no `next/font/google`); `lib/openapi.ts` imports `OPENAPI_SOURCE`; `components/api-page.tsx` sets `playground: { enabled: false }`; `wordmark.tsx` masks `/brand/tipme-wordmark-ink.png` and `-accent.png`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement. Layout: `DocsLayout` with nav title = Wordmark (aria-label "TipMe developers"), links: Status (`https://status.usetipme.xyz`, marked coming soon in its page) and `usetipme.xyz`; no GitHub link. `PreviewNotice` above every page title. Reference pages render `<DocsPage full>` with a "Try it is coming with test mode" callout. Search: `createFromSource(source).staticGET` at `/api/search` + `useStaticSearch` (static index, no server).
- [ ] **Step 4:** run theme test → PASS; `pnpm --filter @tipme/docs typecheck` and `lint` → clean.
- [ ] **Step 5:** Commit `feat(docs): TipMe theme, layout, static search and the API reference`.

### Task 4: Build test (static export)

**Files:**

- Test: `apps/docs/test/build-output.test.mjs`

- [ ] **Step 1: Write the test** (reads `apps/docs/out`, skips with a clear message only when `out/` is absent and `CI` is unset; fails in CI):
  - `out/index.html`, `out/404.html`, `out/quick-start/index.html`, each guide, `out/errors/index.html`, `out/whats-new/index.html` exist;
  - reference pages exist for both operations and their HTML contains `/v1/me` and `/v1/pages/{handle}` (HTML-escaped braces accepted);
  - the static search index (`out/api/search` file) parses as JSON and contains "Quick start";
  - every `.html`, `.txt`, `.json` file in `out/` matches none of the provider, "powered by" and regulator patterns from Task 2;
  - no HTML references `fonts.googleapis`, `fonts.gstatic` or any `<script src="http` (no third-party code).
- [ ] **Step 2:** `pnpm --filter @tipme/docs build` once, then `node --test apps/docs/test/*.test.mjs` → all PASS (fix anything red, e.g. library strings).
- [ ] **Step 3:** Commit `test(docs): static export, reference routes and forbidden copy`.

### Task 5: Serve it: Caddy block, edge mount, ship check, docs deploy workflow

**Files:**

- Modify: `deploy/edge/Caddyfile` (new site `{$DOCS_HOST:docs.usetipme.xyz}`), `deploy/edge/compose.edge.yml` (mount `./docs:/srv/docs:ro`), `deploy/edge/edge.env.example` (`DOCS_HOST`, optional), `scripts/ship-production.sh` (the "running edge lacks" check skips placeholders that carry a default)
- Create: `.github/workflows/deploy-docs.yml`, `deploy/scripts/ship-docs.sh`, `docs/runbooks/docs-site.md`
- Test: `scripts/edge-caddy.test.mjs`, `scripts/ship-production.test.mjs`, `scripts/ship-docs.test.mjs`

**Interfaces:**

- Produces: server layout `/srv/tipme-edge/docs/releases/<sha>/` and `/srv/tipme-edge/docs/current -> releases/<sha>` (relative link, swapped atomically, last 3 kept).

- [ ] **Step 1: Write the failing tests**
  - `ship-production.test.mjs`: a running edge without `DOCS_HOST` still ships (`FAKE_EDGE_ENV_MISSING: 'DOCS_HOST'` → status 0 and the Caddyfile replaced); "asks for every setting" now covers only placeholders without a default.
  - `edge-caddy.test.mjs`: `DOCS_HOST=http://docs.edge.test` in `EDGE_ENV`; a temp dir with `current/index.html`, `current/quick-start/index.html`, `current/404.html` mounted at `/srv/docs`; `/` → 200 body of index; `/quick-start` and `/quick-start/` → 200; `/nope` → 404 with the 404 page; responses carry `x-frame-options: DENY`, `x-content-type-options: nosniff`, a CSP with `frame-ancestors 'none'`, and no `Server`.
  - `ship-docs.test.mjs` (fake `ssh` as in ship-production's test): refuses a non-sha version; copies the tarball to `releases/<sha>`, points `current` at it, keeps the last 3.
- [ ] **Step 2:** run the non-Docker tests → FAIL (the edge test needs Docker: CI only, never run locally per the brief).
- [ ] **Step 3:** Implement. Caddy site: `root * /srv/docs/current`, `encode zstd gzip`, `try_files {path} {path}/index.html {path}.html`, `file_server`, headers (HSTS, nosniff, `X-Frame-Options DENY`, `Referrer-Policy strict-origin-when-cross-origin`, CSP `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'`, `-Server`), `/_next/static/*` immutable cache, `handle_errors { rewrite * /404.html; file_server }`. Workflow: `workflow_dispatch`, main only, `production` environment, builds `@tipme/docs`, runs its tests, `deploy/scripts/ship-docs.sh <sha>`.
- [ ] **Step 4:** non-Docker tests → PASS.
- [ ] **Step 5:** Commit `feat(deploy): serve the docs site from the edge Caddy`.

### Task 6: Register, screenshots, PR

**Files:**

- Modify: `docs/third-party-component-register.md` (fumadocs-core, fumadocs-ui, fumadocs-mdx, fumadocs-openapi and notable transitive licences checked in `node_modules`)

- [ ] **Step 1:** Register entry (versions, MIT, use, size of `out/`, tests, decision ADOPTED).
- [ ] **Step 2:** Once each: `pnpm --filter @tipme/docs test`, `typecheck`, `lint`, `pnpm format:check` (scoped), the docs build. Record results.
- [ ] **Step 3:** Serve `out/` locally; four screenshots (home desktop light, home phone dark, reference desktop dark, reference phone light) to the `pr-assets` branch.
- [ ] **Step 4:** Commit, push, mark the draft PR ready with the screenshots and the owner's steps (DNS `docs.usetipme.xyz` → the server, recreate the edge once, run "Deploy docs").
