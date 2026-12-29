# Architecture and repository boundaries

> As built, checked on 28 December 2026. The choices themselves are in `docs/adr/`; running it is in `docs/runbooks/`.

```text
tipme/
  apps/
    web/            # Next.js: marketing, tip pages, checkout, dashboard, admin
    api/            # NestJS: the website's API; src/public is the developer API, its own process
    worker/         # BullMQ: queue handlers, transfers, reconciliation, notifications
    docs/           # the developer docs, a static site (docs.usetipme.xyz)
  packages/
    contracts/      # shared DTOs, schemas, limits, event ids and the feature switches
    domain/         # money, fees, ledger and state machines; no framework, no database
    database/       # Drizzle schema, migrations and every database operation
    payments/       # payment provider interface and adapters, the pretend one included
    mail/           # email templates and mail providers
    observability/  # logs, traces, metrics, error reports
    ui/             # tokens, accessible components, signature motion
    config/         # shared lint and TypeScript settings
  deploy/           # Dockerfiles, Compose files, the edge proxy, server scripts
  docs/             # decisions, architecture, runbooks, security
  tests/            # integration, browser and lab speed tests
  .github/          # checks and deploy workflows
```

## Where it runs
One server runs staging and production as two Compose projects behind one edge proxy (Caddy). Production keeps two copies of the API and the website (blue and green) and switches between them, so a release drops nothing. Production's Postgres is a managed service; staging's runs on the server. Photos are in object storage when it is configured. The website moved from Vercel to this server on 26 November 2026. Details: `docs/runbooks/production.md`, `docs/runbooks/staging-setup.md`.

## Settings
Features are turned on and off by staff in the admin and stored in the database (`feature_switches`, listed in `packages/contracts/src/switches.ts`). Fees and prices are set there too. Secrets, addresses and safety gates stay in the environment. Details: `docs/runbooks/settings-and-switches.md`.

## Source of truth
- Postgres is authoritative for profiles, payment records, settlement data and the ledger.
- Redis is ephemeral for locks/cache and durable-ish work queue *only in combination with DB outbox*; financial work must survive Redis loss via durable DB records.
- The API authoritatively calculates fee quotes and permitted amount ranges. UI displays response but never calculates payment truth.
- Provider is authoritative for capture/settlement outcomes; stored raw event references and normalized observations are audited.

## Logical bounded contexts
- Identity: users, sessions, auth, verification, consent.
- Profiles: public handles, images, visibility, review status.
- Appreciation: tip intent, donor message, campaign attribution.
- Payment orchestration: quotes, payment attempts, processor adapters, events.
- Finance: balanced ledger, clearing, settlement, payouts, refunds, disputes, reconciliation.
- Engagement: notifications, emails, QR sharing, recipient gratitude inbox.
- Operations: role-based support tooling, risk, immutable audit trail.

## Dependency rules
`web -> contracts, domain, ui`; `api -> contracts, domain, database, payments, mail, observability`; `worker ->` the same, reaching `domain` through `database`; `ui -> no API or database`; `contracts` and `domain -> no framework or database`; `docs` reads the generated API file, never the API's code; API/worker may share domain libraries but never import each other's app bootstraps.

## Runtime request flow
1. Browser obtains cached server-rendered recipient profile (public-safe data only).
2. Guest chooses tip amount; API validates server-side and returns fresh quote (amount, currency, fees, payable total, expiry).
3. Guest initiates intent with idempotency key; API persists intent + attempt.
4. The payment provider returns a checkout address or a payment to finish on TipMe's own page (the pretend provider, locally). External redirects do not mark payment successful.
5. Signed provider event or authoritative status check drives payment state transition + ledger in one DB transaction, writes outbox.
6. Worker dispatches receipt/notification, reconciles pending transaction asynchronously.
7. Public receipt polls/refreshes status using an opaque authorization token without exposing private details.

## Cache discipline
- Public approved profile data: CDN/cache with versioned invalidation and bounded TTL.
- Sensitive, checkout, per-user dashboard and receipts: `private, no-store`; no public CDN caching.
- Profile updates trigger invalidation and OG-image refresh.

## Scaling discipline
Today: three API copies and one website copy per colour, two workers, managed Postgres and one Redis, on one server. Add replicas or machines after load tests and SLO evidence. No microservices, Kafka, Kubernetes or multi-region writes by default. Maintain a scale decision log with real metrics.
