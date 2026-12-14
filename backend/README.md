# Backend - Hiring Optimization & Automation Platform

NestJS 11 + TypeORM + PostgreSQL + Redis (`ioredis`) API + Mocha, Chai, Sinon for testing.

For what the project is, how the matching and clustering work, the architecture diagrams and the
live demo, see the [root README](../README.md).

## Run it

```bash
cp .env.example .env          # fill with real secrets
docker compose up -d          # PostgreSQL (DB_PORT) and Redis (REDIS_PORT, default 6379)
npm ci
npm run migration:run
npm run db:seed               # optional: demo companies, users, vacancies
npm run start:dev
```

The API listens on `PORT` (3000 by default). Swagger is at http://localhost:3000/api/docs.

It refuses to start if a required environment variable is missing, so a bad config fails at boot
rather than at the first request.

## Redis

Redis (`ioredis`, backed by Docker locally and Render Key Value in production via `REDIS_URL`) handles three concerns:

- **Tenant-scoped filter caching (`VacancyService`):** Caches existing vacancy tags and language codes under `vacancies:{tags|languages}:tenant:<tenantId>` and `vacancies:{tags|languages}:public` (5-minute TTL) and invalidates both tenant and public keys on vacancy create, tag/language update, or delete. Cache helpers fail open to PostgreSQL if Redis is unreachable.
- **Distributed rate limiting (`RedisThrottlerStorage`):** Stores `@nestjs/throttler` counters in Redis using an atomic Lua `INCR` + `PEXPIRE` + `PTTL` script so limits survive restarts and share state across instances.
- **Distributed locks (`BillingService`):** Serializes concurrent Stripe Checkout creation (`lock:billing:checkout:<tenantId>`, 15s) and guards simultaneous duplicate webhooks (`lock:billing:webhook:<eventId>`, 30s) via `SET ... PX NX` and a token-checked Lua unlock, avoiding long-lived PostgreSQL row locks during Stripe HTTP calls.

## Tests

```bash
npm test
```

520+ specs across 15 suites, run with Mocha, Chai and Sinon against real PostgreSQL and Redis instances.

No setup needed. `test/hooks.ts` brings up throwaway Postgres (`65432`, tmpfs storage with `fsync=off`) and
Redis (`6380`, `REDIS_URL=redis://localhost:6380`) containers (`test/docker-compose.yml`), waits for
`pg_isready` and `redis-cli ping`, creates the `ut_test` database, runs the suite and tears both containers
down afterwards.

Set `WITHOUT_DOCKER=1` to skip provisioning and run against PostgreSQL and Redis instances you started yourself.

## Migrations

Schema changes are versioned. Never use `synchronize`.

```bash
npm run migration:generate -- src/migrations/DescribeTheChange
npm run migration:run
npm run migration:revert
npm run migration:show
```

In production the compiled migrations run instead: `npm run migration:run:prod`.

## Module layout

Organised by domain. Each module owns its controller, service, DTOs, mappers and specs.

| Module              | Responsibility                                                  |
| ------------------- | --------------------------------------------------------------- |
| `auth`              | login, rotating refresh tokens, logout, password reset          |
| `user`              | user CRUD and role management                                   |
| `tenant`            | companies, super-admin only                                     |
| `candidateProfile`  | experience, location, language proficiencies                    |
| `vacancy`           | vacancies, requirements, filtering                              |
| `question`          | reusable question bank per company                              |
| `vacancySubmission` | applications, match scoring, filtering                          |
| `clustering`        | feature vectors, k-means, cron re-clustering                    |
| `interview`         | scheduling, cancellation, email notifications                   |
| `billing`           | Stripe subscriptions, checkout locks, webhooks                  |
| `redis`             | `ioredis` client, fail-open cache, Lua locks, throttler storage |
| `sapling`           | AI-generated-text detection                                     |
| `mail`              | SendGrid wrapper                                                |

Cross-cutting concerns live in `guards/` (RBAC), `middlewares/` (JWT), `interceptors/` (tenant
scoping, serialization) and `decorators/`.
