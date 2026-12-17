# Meter

Know which customer is costing you money. Meter records what each customer of your AI agents used, what it cost you and what you charged, and prices it against their plan.

## Quick start

You need Docker with Compose v2.

```sh
git clone https://github.com/saashangar/meter.git
cd meter
docker compose up --build -d --wait   # or: make up
```

| What | Where |
| --- | --- |
| Landing page | http://localhost:3181 |
| Demo, no server needed | http://localhost:3181/demo/ |
| Dashboard | http://localhost:3181/app/ |
| Swagger UI | http://localhost:5180/docs |
| Health check | http://localhost:5180/api/v1/healthcheck |

The stack starts seeded. The local keys are `local-demo-key` for the demo customer and `local-admin-key` for admin routes. Ports listen on localhost only.

The site has three pages. `/` is the landing page, rendered to HTML at build time so it reads in full without JavaScript, with `llms.txt` beside it. `/demo/` is the whole dashboard on made-up data kept in your browser: it never calls the API, and Reset starts it over. `/app/` is your own Meter: it opens on a calculator that works before anything is connected. Sign in with the admin key (the server's `ADMIN_API_KEY`) to reach the command center: what you keep this month, the customers losing you money with what you can do about each, your agents, and every customer's month, event by event. The key stays in that browser tab; there are no user accounts.

The demo and the seeded backend tell the same story from one data set (`core/src/demo.ts`): Doug's Dental pays $149 a month and his 312 calls cost $190, so he loses you $41 and sits on top of Needs you. The site builds to static files; only `/app/` needs the API. Set `SITE_URL` for the landing's canonical and link-preview tags. `pnpm shots` retakes the site's pictures from the running demo.

Stop with `make down`. Use `make down.v` to also delete the data.

## Move the meter

One voice call of 4.5 minutes, with what it cost you in four lines:

```sh
curl -X POST http://localhost:5180/api/v1/usage -H 'x-api-key: local-demo-key' \
  -H 'content-type: application/json' -d '{
    "event_id": "call_1", "eventType": "COMPUTE", "units": 4.5, "outcome": "booked",
    "cost_lines": [
      {"item": "telephony", "units": 4.5}, {"item": "speech_to_text", "units": 4.5},
      {"item": "voice_model", "units": 4.5}, {"item": "text_to_speech", "units": 4.5}
    ]}'
```

The reply carries one total, `cost.total: 0.52065`, and the four lines behind it, each with the unit price it used and the date that price took effect. Send the same `event_id` again and the reply says `duplicate: true`: nothing is counted twice, cost lines included.

```sh
# what each customer and agent was charged, cost and left you this month
curl "http://localhost:5180/api/v1/admin/margins?month=$(date -u +%Y-%m)" -H 'x-admin-key: local-admin-key'
```

### The event, field by field (`POST /api/v1/usage`, contract v1)

| Field | | |
| --- | --- | --- |
| `event_id` | required | Your idempotency key, unique per customer |
| `eventType` | required | `API_CALL`, `STORAGE`, `DATA_TRANSFER`, `COMPUTE` or `TOKENS` |
| `units` | optional | What the customer's plan bills for (minutes, chats, tokens) |
| `outcome` | optional | `booked`, `resolved`, `failed` or `none` (default) |
| `timestamp` | optional | When it happened; prices are taken at this time. Defaults to arrival |
| `duration_ms` | optional | How long the call, chat or run took |
| `trace_id` | optional | Your id for the run, to find it in your own logs. Letters, digits and `_ . : -` only, so no text fits |
| `cost_lines` | optional | Up to 20 of `{item, kind?, units?, amount?}`. `kind` is `running` (default) or `setup`. Give `amount` in dollars, or `units` to be costed with the item's price |

An event needs `units`, `cost_lines` or both. Meter stores numbers and labels only: any field it does not know is refused with 422, so prompts, transcripts and message text have nowhere to go.

## Try the API

```sh
API=http://localhost:5180/api/v1
KEY='x-api-key: local-demo-key'

# close the period (admin); the customerId is in the summary
curl -X POST $API/usage/billing/<CUSTOMER_ID> -H 'x-admin-key: local-admin-key'

# invoices, line items and the CSV file
curl $API/invoices -H "$KEY"
curl $API/invoices/<INVOICE_ID> -H "$KEY"
curl $API/invoices/<INVOICE_ID>/download -H "$KEY"
```

| Route | Key | Purpose |
| --- | --- | --- |
| `POST /usage` | customer | Record an event with its cost lines and outcome |
| `GET /usage`, `GET /usage/summary` | customer | Events, and the open period with its price |
| `POST /usage/reports`, `GET /usage/reports/:id`, `.../download` | customer | CSV, JSON or PDF usage report |
| `GET /invoices`, `GET /invoices/:id`, `.../download` | customer | Invoices |
| `POST /admin/customers`, `GET /admin/customers` | admin | Create a customer on one agent's plan (the key is shown once) and list them |
| `POST /admin/agents`, `GET /admin/agents` | admin | The agents you sell, each with a kind |
| `POST /admin/agents/:id/plans`, `GET ...` | admin | An agent's plans: monthly, pay as you go, or both |
| `POST /admin/prices`, `GET /admin/prices` | admin | Provider prices from a date. Adding one never changes lines already costed |
| `GET /admin/events/:id` | admin | One event: its cost total and the lines behind it |
| `GET /admin/margins?month=YYYY-MM` | admin | Charged, setup cost, running cost and what you keep, per customer and per agent, with who is losing you money |
| `GET /admin/needs?month=` | admin | Customers losing you money, biggest first, each with a plan of the same agent that would cover more |
| `POST /admin/needs/dismissals`, `DELETE .../:id` | admin | Leave a customer out of Needs you for a month, and undo it |
| `POST /admin/customers/:id/plan-change`, `GET`, `DELETE` | admin | Move a customer to another plan from their next period, see it, cancel it. The open period keeps its price |
| `GET /admin/customers/:id/timeline?month=` | admin | A customer's month: what they pay, cost and leave you, and each event with its cost lines |
| `GET /admin/feed?limit=` | admin | The latest events across every agent, with their cost |
| `GET /admin/provider-bills/:month`, `PUT ...` | admin | Enter what your providers billed for a month and see how far Meter's cost total is from it |
| `GET /admin/whoami` | admin | Check an admin key |
| `POST /usage/billing/:customerId` | admin | Close the period. A waiting plan change starts with the new period |
| `DELETE /usage/:customerId` | admin | Delete the open period's events and their cost lines. Invoices, reports and their files stay |

## Architecture

```mermaid
flowchart LR
    C[Your app or the dashboard] -->|REST + API key| A[NestJS API]
    A -->|events, totals, invoices| P[(Postgres)]
    A -->|invoice and report jobs| R[(Redis / Bull)]
    R -->|consume| W[Workers<br/>same Node process]
    W -->|line items, status| P
    W -->|invoice and report files| S[(S3-compatible storage<br/>SeaweedFS locally)]
    A -->|authorised download| S
```

## Design decisions

- **Ingest is idempotent in the database.** `event_id` is unique per customer through an index, so retries from the sender are safe even when they race. The event and its cost lines are written in one transaction. A replay returns 200 with `duplicate: true` and what was first recorded.
- **No running total.** Totals are summed from events when read and when a period closes, so a busy customer's events never queue on one row lock.
- **Past costs don't move.** A cost line stores the price it was costed at and that price's date. A price change adds a row with a new effective date.
- **Agents are a dimension.** One install serves one founder; customers and plans belong to an agent. Customers created without an agent join the default agent.
- **Closing a period is two steps.** One transaction snapshots the totals and the plan prices into a pending invoice and claims its events. A queue worker then writes the line items and the file. The worker is safe to repeat, retries on failure, and unissued invoices are queued again on boot.
- **Periods are calendar months in UTC.** A period ends at the last millisecond of the month it starts in, and the next one starts right after it. A new customer's first period starts at signup.
- **Money is computed with integers**, in `core/`, which the API and the dashboard share. Each invoice line is rounded half up to cents, and the total is the sum of the lines. Costs keep six decimals.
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

## Tests

```sh
make test
```

Starts the stack, then runs the unit tests, the API tests and the browser tests against it. The browser tests use the seeded demo: the calculator, a losing customer, an action and its Undo, a customer's timeline, and the phone layout; the demo with no server, offline, across a reload and through Reset; and the landing with JavaScript off. One API test checks that the demo in the browser and the seeded API give every demo customer the same margins. Pricing, cost and cap math, and period dates, have unit tests. Duplicate rejection, auth, closing a period and deleting usage are tested over HTTP against the running service and its Postgres.

## Current limits

- Periods are closed by an admin call. There is no scheduler. An early close dates the invoice to the month end, and later usage goes to the next month's period. Every close bills the full base fee.
- Events count toward the period that is open when they arrive, whatever their `timestamp`. Monthly margins go by `timestamp`.
- No payment provider is connected.
- One key per customer, with no rotation or revocation.
- Plans can be added but not edited. A customer can be moved to another plan from their next period.
- Workers run inside the API process.
- TLS is left to a reverse proxy.

## Stack

NestJS, TypeScript, Drizzle ORM, PostgreSQL, Redis, Bull, SeaweedFS, Docker Compose.

## License

MIT. See [LICENSE](LICENSE).
