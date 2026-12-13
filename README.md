# Usage metering for AI apps

Send token and API-call events. The service meters them per customer, prices them against the customer's plan and produces an invoice.

![The demo in live mode, showing metered usage and an issued invoice](docs/demo-live.png)

## Quick start

You need Docker with Compose v2.

```sh
git clone https://github.com/kbtanvir/billing-tracker-system.git
cd billing-tracker-system
docker compose up --build -d --wait   # or: make up
```

| What | Where |
| --- | --- |
| Demo | http://localhost:8082 |
| Swagger UI | http://localhost:8081/docs |
| Health check | http://localhost:8081/api/v1/healthcheck |

The stack starts with three demo customers. The local keys are `local-demo-key` for the customer Atlas AI and `local-admin-key` for admin routes. Ports listen on localhost only.

Stop with `make down`. Use `make down.v` to also delete the data.

## Demo

Open http://localhost:8082. It starts in **simulated mode**, where all data is made up in the browser.

Switch to **live mode** and press Connect. Ingest, replay, quota and close cycle then call the local API, and the invoice shown is the one the service issued.

## Try the API

```sh
API=http://localhost:8081/api/v1
KEY='x-api-key: local-demo-key'

# record usage; send it twice and the second reply says duplicate
curl -X POST $API/usage -H "$KEY" -H 'content-type: application/json' \
  -d '{"event_id":"evt_1","eventType":"TOKENS","units":1420000}'

# current period and amount due
curl $API/usage/summary -H "$KEY"

# close the period (admin); the customerId is in the summary
curl -X POST $API/usage/billing/<CUSTOMER_ID> -H 'x-admin-key: local-admin-key'

# invoices, line items and the CSV file
curl $API/invoices -H "$KEY"
curl $API/invoices/<INVOICE_ID> -H "$KEY"
curl $API/invoices/<INVOICE_ID>/download -H "$KEY"
```

| Route | Key | Purpose |
| --- | --- | --- |
| `POST /usage` | customer | Record an event: `API_CALL`, `STORAGE`, `DATA_TRANSFER`, `COMPUTE` or `TOKENS` |
| `GET /usage`, `GET /usage/summary` | customer | Events, and the open period with its price |
| `POST /usage/reports`, `GET /usage/reports/:id`, `.../download` | customer | CSV, JSON or PDF usage report |
| `GET /invoices`, `GET /invoices/:id`, `.../download` | customer | Invoices |
| `POST /admin/customers`, `GET /admin/customers` | admin | Create a customer (the key is shown once) and list them |
| `POST /usage/billing/:customerId` | admin | Close the period |
| `DELETE /usage/:customerId` | admin | Delete the open period's events and zero its totals. Invoices, reports and their files stay |

## Architecture

```mermaid
flowchart LR
    C[Your app or the demo] -->|REST + API key| A[NestJS API]
    A -->|events, totals, invoices| P[(Postgres)]
    A -->|invoice and report jobs| R[(Redis / Bull)]
    R -->|consume| W[Workers<br/>same Node process]
    W -->|line items, status| P
    W -->|invoice and report files| S[(S3-compatible storage<br/>SeaweedFS locally)]
    A -->|authorised download| S
```

## Design decisions

- **Ingest is idempotent in the database.** `event_id` is unique per customer through an index, so retries from the sender are safe even when they race. The event insert and the running total share one transaction. A replay returns 200 with `duplicate: true`.
- **Running totals next to the event log.** Reading the bill does not scan events. The price is a row lock per customer during ingest.
- **Closing a period is two steps.** One transaction snapshots the totals and the plan prices into a pending invoice and claims its events. A queue worker then writes the line items and the file. The worker is safe to repeat, retries on failure, and unissued invoices are queued again on boot.
- **Periods are calendar months in UTC.** A period ends at the last millisecond of the month it starts in, and the next one starts right after it. A new customer's first period starts at signup.
- **Money is computed with integers.** Each invoice line is rounded half up to cents, and the total is the sum of the lines.
- **Keys, not user ids.** The customer comes from the API key, never from the request. Keys are stored as SHA-256 hashes, which suits long random keys. Every route is protected unless marked public. Admin routes take a separate key from the environment.
- **Plain S3 for files.** Only basic bucket and object calls are used. Objects stay private and downloads go through the API.

## Deploying

Copy `.env.example` to `.env` and set your values. In production the server refuses to start with the local admin key or with demo seeding on.

| Variable | Purpose |
| --- | --- |
| `NODE_ENV=production` | Enables the key checks |
| `ADMIN_API_KEY` | A long random value |
| `SEED_DEMO=false` | No demo customers |
| `DATABASE_URL` | Your Postgres |
| `ALLOWED_URLS` | Browser origins allowed to call the API |

### Cloudflare R2 or another S3 service

Create a bucket, then set these. No code change is needed.

```sh
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
S3_REGION=auto
S3_BUCKET_ID=<bucket>
S3_ACCESS_KEY=<access-key-id>
S3_SECRET_KEY=<secret-access-key>
```

The compose file still starts the local storage container. It goes unused when `S3_ENDPOINT` points elsewhere.

The deploy workflows in `.github/workflows` run only when triggered by hand.

## Tests

```sh
make test
```

Starts a throwaway copy of the stack, runs the tests and removes it. Pricing math and period dates have unit tests. Duplicate rejection, auth, closing a period and deleting usage are tested over HTTP against the running service and its Postgres.

## Current limits

- Periods are closed by an admin call. There is no scheduler. An early close dates the invoice to the month end, and later usage goes to the next month's period. Every close bills the full base fee.
- Events count toward the period that is open when they arrive.
- No payment provider is connected.
- One key per customer, with no rotation or revocation.
- Plans are defined in the seed script, which rewrites them on boot.
- Workers run inside the API process.
- TLS is left to a reverse proxy.

## Stack

NestJS, TypeScript, Drizzle ORM, PostgreSQL, Redis, Bull, SeaweedFS, Docker Compose.

## License

MIT. See [LICENSE](LICENSE).
