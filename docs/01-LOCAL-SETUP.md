# Local setup: Mac / Apple Silicon and Linux

How to run TipMe on your own computer. Nothing here touches real money, real email or a server.

## A. What you need

- Git and the GitHub CLI.
- Node, the version in `.nvmrc` (`nvm install && nvm use`, or fnm or mise). A different version is refused.
- pnpm through Corepack: `corepack enable`. The version is pinned in `package.json`.
- Docker Desktop, or Docker Engine with the Compose plugin.

## B. First run

```sh
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env
pnpm infra:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

- `.env` holds local-only values and is never committed. The API and the worker refuse to start, naming the setting, when one is missing or wrong.
- `pnpm infra:up` starts Postgres, Redis and a local trace viewer. `pnpm infra:down` stops them and keeps the data.
- `db:migrate` and `db:seed` refuse any database that isn't on this computer. The seed makes two fictional pages, `/@ada` and `/@tobi`.
- Sign in with any email address. The code is in the pretend inbox at http://localhost:3000/dev/inbox.
- To open the admin area: `pnpm ops:grant-owner --email you@example.com`, then `/ops`.

The settings each part needs, and the pretend payment scenarios (`pnpm mock:pay`), are in [the setup notes by pull request](BOOTSTRAP-SETUP.md).

## C. Ports

| What         | Where                                                             |
| ------------ | ----------------------------------------------------------------- |
| Website      | http://localhost:3000 (the API accepts calls only from this name) |
| API          | http://localhost:4000, with routes under `/v1`                    |
| API health   | http://localhost:4000/health                                      |
| Trace viewer | http://127.0.0.1:16686                                            |
| Postgres     | `localhost:5432`                                                  |
| Redis        | `localhost:6379`                                                  |
| Docs site    | http://127.0.0.1:3002 (`pnpm --filter @tipme/docs dev`)           |

`pnpm dev` starts the docs site too. The public developer API is a separate process from the same code (`apps/api/dist/public/main.js`).

## D. Checks

| Command                 | What it does                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------- |
| `pnpm format:check`     | Formatting                                                                                          |
| `pnpm lint`             | Governance files, then lint                                                                         |
| `pnpm typecheck`        | Types                                                                                               |
| `pnpm test`             | Unit tests                                                                                          |
| `pnpm build`            | Every package and app                                                                               |
| `pnpm test:integration` | Real Postgres and Redis ([test services](runbooks/test-services.md) start and stop on their own)    |
| `pnpm test:e2e`         | Browser tests; set a [lane](runbooks/e2e-lanes.md) when another worktree may be running them too    |
| `pnpm api:openapi --check`, `pnpm docs:generate --check` | The generated API file and documents are current                   |

A push runs the format check, lint, type check and unit tests first, and needs `pnpm build` to have run.

**Turbo cache housekeeping:** every git worktree shares one Turborepo cache at the main worktree's `.turbo/cache`, and turbo never shrinks it. The pre-push hook ends with `scripts/trim-turbo-cache.mjs`, which drops cache entries last used more than 3 days ago, then the oldest entries until the cache is under 8 GB (`TURBO_TRIM_DAYS` and `TURBO_TRIM_MAX_GB` override both, down to one hour and 1 GB). It never blocks a push and does nothing on CI. Run it by hand with `pnpm cache:trim`.

## E. Never

- Point a local command at a database on a server, or put a real secret in `.env.example`.
- Use a live payment key on your computer. The partner's sandbox checks take a sandbox key only, and are run by a person.
