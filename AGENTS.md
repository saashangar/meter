# Working on Meter

Meter tells a founder who sells AI agents which customer is costing them money.
This file is for anyone changing the code, human or agent. Read it before the
first change.

## Layout

| folder | what | package |
| --- | --- | --- |
| `core/` | Pure TypeScript: plan pricing, price at a date, cost rollup, margin, cap state, and the demo data set. No I/O. | `@eg/meter-core` |
| `backend/` | NestJS API on Postgres (Drizzle) and Redis (Bull). | `@eg/meter-backend` |
| `dashboard/` | Vite + React + TypeScript. Calls the API on the same origin under `/api`. Four pages: the landing at `/` (prerendered at build), the demo at `/demo/`, the console at `/app/`, and a customer's own page at `/p/#<token>`. Screens read through one `MeterSource` (`src/data/`): `api` talks to the backend, `browser` keeps the seeded demo in the browser. | `@eg/meter-dashboard` |
| `vitest/` | API tests against a running backend and its Postgres. `vitest/receiver/` is a stand-in for the founder's app that the lever and webhook tests call. | `@eg/meter-vitest` |
| `examples/` | Code a founder copies into their app, such as verifying Meter's signature. Tested. | |
| `playwright/` | Browser tests against a running dashboard. | `@eg/meter-playwright` |
| `ml/` | Python with uv, CPU only: the forecast, trained and evaluated on synthetic customers. `make ml` writes `core/src/forecast-model.json`, which `core` scores in TypeScript; nothing runs Python at runtime. | |
| `collector/` | Go, standard library only: runs next to the founder's agent, queues events on disk and sends them to the API's ingest. Its own `go.mod`; not a pnpm package. | |

This folder is its own pnpm workspace: run every command from here. The backend
links `core` as `meter-core` (`link:../core`); the dashboard reads `core/src`
through a Vite alias. Nothing is imported from outside this folder.

## Ports

| | port |
| --- | --- |
| dashboard | 3181 |
| API | 5180 (Swagger UI at `/docs`, OpenAPI at `/docs-json`) |
| Postgres / Redis / storage (from compose, localhost only) | 5181 / 5182 / 5183 |
| test receiver (compose profile `test`) | 5184 |

Ports live in each component's `.env` (`backend/.env`, `dashboard/.env`, copied
from their `.env.example`), not in code.

## Commands

```sh
pnpm install
make up.test                          # the whole stack, seeded, with the test receiver
pnpm test                             # core and backend unit tests
pnpm test:api                         # API tests against the running stack
pnpm test:e2e                         # browser tests against the running stack's web
make collector.test                   # the collector's Go tests, with -race
make collector && pnpm test:collector # the collector against the stack: it kills the api and itself
make bench                            # the collector's intake rate and latency
make ml                               # retrain the forecast: model file, metrics, chart
make ml.test                          # the forecast's Python tests
```

`test:api`, `test:e2e`, `gen` and `shots` go through `scripts/stack.mjs`, which
finds the stack's ports in Docker and prints the target first. Name another
compose project with `METER_STACK=<project>`, or a stack outside compose with
`TEST_API_URL` and friends (see the script's header).

Developing outside Docker:

```sh
pnpm deps        # Postgres, Redis and storage only
pnpm db:sync     # generate a migration from the schema, then migrate (dev only)
pnpm db:seed     # plans, and demo agents and customers
pnpm dev         # backend on 5180 and dashboard on 3181, both reloading
pnpm gen         # regenerate the dashboard's API client from the running backend
pnpm shots       # retake the site's pictures from the running demo
```

Stop the compose `api` and `web` services first (`docker compose stop api web`),
or the dev servers will find their ports taken.

## Building a feature

Work in this order, and keep each step green before the next:

1. **Design**: what the founder sees and which numbers back it.
2. **Schema**: change `backend/src/modules/drizzle/schema.ts`, then `pnpm db:sync`.
3. **Math**: anything that computes money goes in `core/` with unit vectors.
4. **Service**, then **controller**.
5. **Codegen**: `pnpm gen` against the booted backend.
6. **UI**.
7. **API test** in `vitest/` against the running backend.
8. **Gap check** against what was designed.

## Rules

These each cost real rework when skipped. None is a style preference.

- **Numbers only.** Meter stores counts, durations, costs and outcome labels.
  Never prompts, transcripts, recordings or message text. The API rejects any
  field it does not know, so free text has nowhere to go. Keep it that way:
  never add a free-form string or JSON field to the ingest body.
- **`@ApiResponse({ type })` on every controller method** (or `@ApiOkResponse`,
  `@ApiCreatedResponse`). Without it the generated client types the call as
  `void` and the dashboard silently loses the response shape.
- **Run Orval against the booted backend**, after any DTO or controller change.
  A backend started with `ts-node --transpile-only` drops decorator metadata,
  and the generator's `clean` then wipes `dashboard/src/api/generated`.
- **No env fallbacks.** Read settings with `requireEnv` (`backend/src/env.ts`).
  A missing value throws at startup; it never quietly becomes a default.
- **Migrations are generated, never hand-written.** Change the schema and run
  `pnpm db:sync`. Production only migrates (`prod:db:migrate`); it never
  generates.
- **Money math lives in `core/`.** Exact decimals through BigInt, rounded half
  up once. The backend and the dashboard call the same functions, so a figure
  is the same wherever it shows.
- **Past numbers don't move.** A cost line keeps the price it was costed at and
  that price's date. Changing a price adds a row with a new effective date.
- **API tests run against a real backend and Postgres.** No mocks.
- **One demo data set.** The backend seed and the in-browser demo both read
  `core/src/demo.ts`. Change the story there, and the landing's numbers with it:
  `core/test/demo.test.ts` holds them to the page.
- **The buyer never sees cost or margin.** Anything a founder's customer can
  read is stripped of cost, margin and providers on the server: the buyer
  view is built from a list of allowed fields, never by deleting fields from
  a bigger object. `vitest/api/buyer.test.ts` scans its raw JSON.
- **A cap never stops a session.** A session's first check answer is kept.
  Meter never answers "stop"; the founder's app goes cheaper or to a person
  for new work only.
- **Meter only calls URLs that pass `resolveSafe`** (`backend/src/modules/hooks/`),
  at the moment of each call, and connects to the address it checked. Every
  call is signed. Never add a fetch to a founder-given URL that skips `deliver`.
- **A forecast is a prediction.** It is marked as one and never counted in
  You keep. The model only ships if it beats the baselines on held-out
  customers (`ml/`); if it stops beating them, the baseline ships, and the
  README says so. After retraining, commit the model file and the parity
  cases together: `core/test/forecast.test.ts` holds them to each other.
- **One click with Undo only for what saves the founder money.** Anything the
  founder's customer would feel asks first (`ASK_FIRST` in `core`).
