# Local test services start and stop themselves

The integration and browser tests need Docker's `postgres` and `redis` (`docker-compose.yml`, the
`tipme-postgres-1` and `tipme-redis-1` containers). On the Mac, `scripts/test-services.mjs` starts them,
and Docker Desktop itself, when a test run needs them, and stops them once nobody has used them for a
while, so they stop holding memory. It is shared-use safe: several agents can test at the same time.

## What starts them

These take a **lease** first, which starts Docker Desktop and the two services if needed:

| Entry point                                                                     | Lease held by                                      |
| ------------------------------------------------------------------------------- | -------------------------------------------------- |
| `pnpm test:integration`, `node scripts/test-integration.mjs`                    | the runner, for the whole run                      |
| `pnpm test:e2e`, `pnpm review:screens`, `node scripts/prepare-e2e-database.mjs` | the database step, then the API server (below)     |
| `pnpm exec playwright test …` (also `pnpm test:e2e`)                            | the API web server, for as long as Playwright runs |

The pre-push hook and `pnpm test` (unit tests) need no database and don't touch Docker.

Anything else that uses the services can hold a lease by running under `with`:

```sh
cd /Users/dev/Workspace/SynqHQ/Tipme && node scripts/test-services.mjs with -- pnpm dev
```

## How it decides to stop

- A lease is a file in `~/.cache/tipme/test-services/leases` naming the processes that use the services.
  It goes when the run ends. A lease whose processes are all dead (a run that was killed) is stale and
  ignored, so a crashed run never keeps the services up for ever.
- One background **reaper** per Mac watches the leases (log: `~/.cache/tipme/test-services/reaper.log`).
  After **10 minutes** with no live lease it stops `postgres` and `redis` with `docker compose stop`, a
  graceful shutdown with a two-minute wait. It never kills, removes or `down`s them; the data stays.
- After **30 minutes** with no live lease it also quits Docker Desktop, but only if no container at
  all is still running, so anything else you run in Docker is never stopped.
- Every start and stop decision is taken under one lock, and the reaper reads the leases again under it
  just before stopping. A run that starts during the wait keeps everything up.

## Settings

| Variable                  | Default                        | Meaning                                                            |
| ------------------------- | ------------------------------ | ------------------------------------------------------------------ |
| `TIPME_SERVICES_AUTO`     | on                             | `0` turns it all off: nothing is started or stopped (the old way)  |
| `TIPME_SERVICES_IDLE_MIN` | `10`                           | minutes with no lease before the services stop                     |
| `TIPME_DOCKER_IDLE_MIN`   | `30`                           | minutes with no lease before Docker Desktop quits; `0` never quits |
| `TIPME_SERVICES_DIR`      | `~/.cache/tipme/test-services` | lease folder (tests only)                                          |

The reaper takes the idle values from the run that started it. It does nothing at all on CI (`CI=true`,
which has its own service containers) or when `DATABASE_URL` / `REDIS_URL` point anywhere but this Mac's
`127.0.0.1:5432` / `127.0.0.1:6379`.

## By hand

```sh
cd /Users/dev/Workspace/SynqHQ/Tipme && node scripts/test-services.mjs status
cd /Users/dev/Workspace/SynqHQ/Tipme && node scripts/test-services.mjs up
cd /Users/dev/Workspace/SynqHQ/Tipme && node scripts/test-services.mjs down
```

`status` shows whether it is on, Docker and the services, every live lease and the reaper. `up` starts
the services without a lease (the reaper stops them after the idle wait). `down` stops them now, and
refuses while any live lease exists. `acquire [--pid N]` and `release <lease>` hold a lease by hand
(`acquire` defaults to the calling shell's pid).
