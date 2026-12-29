# TipMe

TipMe lets people receive tips through a personal page, a link or a QR code. Supporters need no app and no account. The site is [usetipme.xyz](https://www.usetipme.xyz) and the developer docs are at [docs.usetipme.xyz](https://docs.usetipme.xyz).

This repository holds everything: the website, the APIs, the background worker, the developer docs, the shared packages and the deploy files.

## What is where

| Folder                   | What it is                                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `apps/web`               | The website: marketing pages, tip pages, checkout, the dashboard and the admin (Next.js)                         |
| `apps/api`               | The API the website uses, and the public developer API (`src/public`), which runs as its own process (NestJS)    |
| `apps/worker`            | Background jobs: emails, transfers, reconciliation, reports (BullMQ)                                             |
| `apps/docs`              | The developer docs site                                                                                          |
| `packages/contracts`     | Shapes, limits and feature switches shared by the apps                                                           |
| `packages/domain`        | Money, fees, the ledger and state machines, with no framework or database                                        |
| `packages/database`      | The schema, migrations and every database operation (Drizzle, Postgres)                                          |
| `packages/payments`      | The payment provider adapters, the pretend one included                                                          |
| `packages/mail`          | Email templates and mail providers                                                                               |
| `packages/observability` | Logs, traces, metrics and error reports                                                                          |
| `packages/ui`, `config`  | Shared interface parts, and lint and TypeScript settings                                                         |
| `deploy`                 | Dockerfiles, Compose files, the edge proxy and the server scripts                                                |
| `docs`                   | Decisions, architecture, runbooks and security notes                                                             |

## Run it on your computer

You need Node (the version in `.nvmrc`), pnpm through Corepack, and Docker.

```sh
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env
pnpm infra:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Then open http://localhost:3000. Local runs use a pretend payment provider and a pretend inbox (`/dev/inbox`), so no money moves and no email is sent. More: [local setup](docs/01-LOCAL-SETUP.md).

## Read first

1. `AGENTS.md`, then the nearest `AGENTS.md` to the files you will change: the rules everyone, person or agent, works by.
2. `docs/00-DECISIONS.md`: what is decided, what is only proposed and what is still open. Nothing in this repository is a legal, regulatory or payment-partner approval.
3. `docs/02-ARCHITECTURE.md` and `docs/03-DOMAIN-AND-PAYMENTS.md`: the hard boundaries.
4. `docs/agent/ACTIVE_TASK.md` and `docs/agent/HANDOFF.md`: what is being worked on.

## Day to day

- Branch from `dev` and open the pull request into `dev`, which deploys to staging. `main` is what production deploys, by hand, with the owner's approval.
- Before pushing: `pnpm build`, then `git push`; the hook runs the format check, lint, type check and unit tests. How the tests are laid out: [test plan](docs/quality/test-plan.md).
- Features are turned on and off by staff in the admin, not in code: [settings and switches](docs/runbooks/settings-and-switches.md).
- Deploying: [production](docs/runbooks/production.md), [staging](docs/runbooks/deploy-and-rollback.md), [developer docs](docs/runbooks/docs-site.md).
