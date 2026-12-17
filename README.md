# Meter

Know which customer is costing you money.

You sell an AI agent (a voice receptionist, a support chatbot, a coding
agent) for a flat monthly price, and you pay for every call it takes. Meter
records what each customer used, what it cost you and what they pay, and
shows you who is losing you money, with what to do about them: move them to
another plan, cap them, or ask your app to use a cheaper model. It warns you
before a bad month happens, and gives each customer a page of what the agent
did for them, without your costs.

Meter is self-hosted and stores numbers only: counts, durations, costs and
outcome labels. Never prompts, transcripts, recordings or message text.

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

Every host port can be moved with `WEB_PORT`, `API_PORT`, `DB_PORT`,
`REDIS_PORT` and `STORAGE_PORT` (see [Self-hosting](#self-hosting)).

## Connect your agent

After each call, chat or run, your agent sends Meter one event with the
customer's key. Here is one voice call of 4.5 minutes, with what it cost you
in four lines:

```sh
curl -X POST http://localhost:5180/api/v1/usage -H 'x-api-key: local-demo-key' \
  -H 'content-type: application/json' -d '{
    "event_id": "call_1", "eventType": "COMPUTE", "units": 4.5, "outcome": "booked",
    "cost_lines": [
      {"item": "telephony", "units": 4.5}, {"item": "speech_to_text", "units": 4.5},
      {"item": "voice_model", "units": 4.5}, {"item": "text_to_speech", "units": 4.5}
    ]}'
```

The reply carries one total, `cost.total: 0.65565`, and the four lines behind it, each with the unit price it used and the date that price took effect. Send the same `event_id` again and the reply says `duplicate: true`: nothing is counted twice, cost lines included.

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

### Or through the collector

Instead of calling Meter from your agent, you can run the collector: a
small Go program that runs next to your agent. Your app
posts each event to it on localhost and gets `202` at once; the collector
keeps the event on disk and sends it on to Meter in batches. If Meter is
slow or down, your agent never notices: the collector falls behind, then
catches up.

It needs Go 1.24 to build, or Docker for the image.

```sh
make collector                  # static binaries in collector/dist: linux and darwin, amd64 and arm64
cd collector
cp .env.example .env            # then set METER_URL and METER_API_KEY
set -a; . ./.env; set +a
./dist/collector-linux-amd64    # the queue goes in ./data
```

Or in the stack: `docker compose --profile collector up -d`, on port 5185.

Your app sends the same event it would send to `POST /api/v1/usage`, with no key:

```sh
curl -X POST http://127.0.0.1:8787/events -H 'content-type: application/json' \
  -d '{"event_id":"call-8f2c","eventType":"COMPUTE","units":4.2,"outcome":"booked",
       "duration_ms":252000,"cost_lines":[{"item":"telephony","units":4.2}]}'
# 202 {"queued":true}
```

| variable | what |
| --- | --- |
| `METER_URL` | Meter's API, ending in `/api/v1` |
| `METER_API_KEY` | the customer's key. Never logged |
| `COLLECTOR_LISTEN` | where your app posts, such as `127.0.0.1:8787`. Keep it local: the intake has no key of its own |
| `COLLECTOR_DATA_DIR` | the queue on disk, and the dead letter |
| `COLLECTOR_QUEUE_MAX` | how many events may wait. Past it the oldest are dropped, counted and logged; your app is never refused |
| `COLLECTOR_BATCH_SIZE`, `COLLECTOR_BATCH_AGE` | send when this many wait, or when the oldest has waited this long |
| `COLLECTOR_RETRY_MIN`, `COLLECTOR_RETRY_MAX` | backoff while Meter is away: doubling, with jitter |

Every one is required; a missing or malformed value stops it before it
starts, with each problem named.

- **Nothing lost on a crash.** Each event is written to the queue file before
  the `202`. A kill, even `kill -9`, loses nothing; the file is synced to the
  disk every second, against a power cut. A record half-written by a crash is
  cut off on the next start.
- **Nothing counted twice.** Every event keeps its `event_id`, and Meter counts
  an `event_id` once. So after any doubt (a crash mid-batch, a timeout) the
  collector simply sends again.
- **Retries.** A network error, a timeout, a 5xx, 408 or 429 means Meter is
  away or busy: the batch waits and goes again. Any other 4xx is Meter's
  answer, and sending again won't change it: the event goes to
  `dead-letter.jsonl` in the data folder with the status and the reason, and
  is not retried. Fix the cause, then send them again:
  `jq -c .event dead-letter.jsonl | while read e; do curl -s -X POST localhost:8787/events -d "$e"; done`.
- **Shutdown.** On SIGTERM it stops taking events, sends what is queued for
  up to 10 seconds, and leaves the rest on disk for the next start.
- **`GET /healthz`** answers `ok`. **`GET /stats`** says how many events are
  queued, received, sent, resent and already counted (`duplicates`), dropped
  and dead-lettered, with the last error.

`make bench` posts events to the collector over loopback, with the queue on
disk and the sender draining it to a stand-in for Meter. On a 12-thread
desktop (i5-11500), it printed:

```
BenchmarkIntake/callers=1-12       50000   195475 ns/op    5116 events/s    126.0 p50-µs    617.0 p95-µs    1367 p99-µs
BenchmarkIntake/callers=8xCPU-12   50000    30533 ns/op   32751 events/s    1791 p50-µs     8901 p95-µs    13410 p99-µs
```

One caller sees a p95 of about 0.6 ms. With 96 callers at once the
collector takes about 33,000 events a second, and each waits longer for its
turn at the queue file (p95 about 9 ms). Your numbers depend on your disk.

`pnpm test:collector` runs it against a real stack: 1,000 events while the
API is killed and brought back, then `kill -9` of the collector mid-flush,
and every event is counted once. It needs `make collector` first.

## Caps and the check

A cap is a limit per customer, in money (what they cost you) or events,
counted over the calendar month. It has two points: past the first, your app
should send new work to a cheaper model; past the second, hand new work to a
person. A point counts as reached when the month's total equals it.

```sh
API=http://localhost:5180/api/v1
# Doug: cheaper model from $160, a person from $200
DOUG=<Doug's customer id, from GET /admin/customers>
curl -X PUT $API/admin/customers/$DOUG/cap -H 'x-admin-key: local-admin-key' \
  -H 'content-type: application/json' \
  -d '{"measure":"money","limit":200,"go_cheap_at":0.8,"hand_off_at":1}'
```

Before new work, your app asks with the customer's key:

```sh
curl -X POST $API/check -H 'x-api-key: <customer key>' \
  -H 'content-type: application/json' -d '{"session_id":"call-8f2d"}'
# {"decision":"go_cheap","reason":"This month has reached $190.00, past the cheaper-model point of $160.00.", ...}
```

**A session is never stopped.** Ask once when a call or chat starts and pass
its `session_id`. The first answer for a session is kept: ask again
mid-call, from any number of workers at once, and you get the same answer, even
after the customer passed the cap. Meter never tells you to stop work in
progress.

**Parallel checks at the edge.** The answer comes from usage Meter has
already received this month. A check reserves nothing. So checks that arrive
together, with no usage landing between them, all get the same answer, and a
new session's answer can only move up (`ok`, then `go_cheap`, then
`hand_off`) as usage arrives. What a customer can spend past a cap is bounded by
the work that started before Meter counted the usage that crossed it. Each
change of state is recorded once, under a row lock, however many events cross
it together. `vitest/api/brake.test.ts` holds this with concurrent requests.

**Fail open.** If Meter is slow or down, your agent keeps answering. Give the
check a short timeout and treat no answer as `ok`:

```js
async function meterSays(customerKey, sessionId) {
  try {
    const res = await fetch(`${METER}/api/v1/check`, {
      method: 'POST',
      headers: { 'x-api-key': customerKey, 'content-type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId }),
      signal: AbortSignal.timeout(300),
    });
    if (!res.ok) return 'ok';
    return (await res.json()).data.decision;
  } catch {
    return 'ok'; // Meter unreachable: the agent keeps answering
  }
}
```

**A voice agent, end to end.** Doug's Dental's receptionist has a cap of $200,
cheaper from $160. At 23:40 Doug's month reaches $160 during a call. That call
already had its answer (`ok`) when it started, so it finishes on the standard
model; Meter records the change and posts it to your webhook. At 23:52 a new
call comes in; your app asks, hears `go_cheap`, and answers on the cheaper
model. At 02:10 the month reaches $200; the next call hears `hand_off` and your
app forwards it to the practice's own number. A call that was running at 02:10
finishes as it started. Had Meter been down at any point, every call would
have been answered as usual.

## Levers

Meter doesn't switch models or pause anyone itself. Your app declares, once,
what Meter may ask it to change and where to ask:

```sh
curl -X PUT $API/admin/levers -H 'x-admin-key: local-admin-key' \
  -H 'content-type: application/json' -d '{"levers":[
    {"key":"model",  "url":"https://your-app.example/meter/levers"},
    {"key":"reread", "url":"https://your-app.example/meter/levers"},
    {"key":"pause",  "url":"https://your-app.example/meter/levers"}]}'
```

Put your app's real address there. Meter resolves the name when you declare
it and refuses one that doesn't resolve or that resolves to a private address
(see [below](#urls-meter-wont-call)), so the placeholder above gets a 422.

| lever | values | in the dashboard |
| --- | --- | --- |
| `model` | `standard`, `cheap` | asks you first: the customer would feel it |
| `reread` | `nightly`, `weekly` | one click with Undo: only saves you money |
| `pause` | `on`, `paused` | asks you first |

Buttons appear only for levers you declared and left on. A pull posts
`{"type":"lever.pull","id","lever","customer_id","customer_name","from","to"}`
to the URL; Undo posts `lever.undo` with `from` and `to` swapped. Answer 2xx to
take it. Meter waits 3 seconds per try and tries three times, backing off, on a
timeout or a 5xx; a 4xx is taken as a no. Until your app says yes, the value
doesn't change.

### Webhook

Set `hook_url` with `PUT /admin/settings`, and Meter posts each change of a
customer's state:
`{"type":"customer.state_changed","id","customer_id","customer_name","from","to","spent","at"}`.
It retries from a queue until your app answers 2xx.

A watch (`PUT /admin/customers/:id/watch`, or **Tell me if they pass** on a
forecast) posts once a month, the first time that customer's cost passes the
amount:
`{"type":"customer.cost_passed","id","customer_id","customer_name","month","amount","spent","at"}`.

### Signing

Every lever call and webhook carries
`x-meter-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">`, keyed
with `HOOK_SECRET`. Verify it on the raw body, and refuse anything older than
five minutes. [`examples/verify-signature.mjs`](examples/verify-signature.mjs)
does both, in plain Node:

```js
import { verifyMeter } from './verify-signature.mjs';

app.post('/meter/levers', express.raw({ type: 'application/json' }), (req, res) => {
  if (!verifyMeter(req.body.toString('utf8'), req.get('x-meter-signature'), process.env.METER_HOOK_SECRET))
    return res.sendStatus(401);
  const { type, lever, customer_id, to } = JSON.parse(req.body);
  // switch the model, change the re-read schedule, or pause the customer
  res.sendStatus(204);
});
```

### URLs Meter won't call

A lever or webhook URL must be `http` or `https`, with no credentials in it.
It is refused if its host resolves to a private, loopback, link-local or other
non-public address (127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16,
169.254.0.0/16 including cloud metadata, ::1, fc00::/7, fe80::/10 and the like).
The name is resolved again at each call and the request goes to the address
that was checked, so a name that changes its answer in between gets nowhere.
To call your own app on a private network, name its host in
`HOOK_PRIVATE_HOSTS`.

## The buyer page

Each customer can have a link to their own month: what the agent did for
them, how much of their plan they used, and their bill, under your name. No
login. Nothing about cost, margin, providers or prices reaches it: the
server builds the page from a short list of allowed fields, and a test reads
the raw JSON for any cost key. Setup work, such as re-reading their site, is
yours and isn't shown.

Make a link on the customer's page in the dashboard, or with
`POST /admin/customers/:id/buyer-link`. The token is shown once; Meter keeps only
its hash. It sits after `#` in the link (`/p/#<token>`), so it never reaches a
server log. Replacing or revoking a link stops the old one at once. Set your
name with `PUT /admin/settings {"brand_name":"..."}`.

## The forecast

One question: *given this customer's costs so far this month, will the month
cost far more than they pay?* "Far more" is at least 1.5 times the price.

When the answer is yes, Needs you shows it before it happens: "Rina's Boutique
will cost you $400 by month end", with what they pay, a small chart of where
the month is heading, **Cap at $99** (asks first: the customer would feel it)
and **Tell me if they pass $99** (a webhook). It is marked **Prediction**, and
it is never counted in You keep. A customer already costing more than they pay
gets the loss itself instead, as before.

**Everything below was trained and measured on synthetic data.** No real
customer's month went into it. The model has learned the shapes of
`ml/meter_ml/synth.py`. Real usage will be lumpier, and the numbers here say
nothing yet about how the model does on it. Retrain on real months before
trusting them.

### How it was judged

- **Data.** 3,000 synthetic customers from a seeded generator. Each has an
  agent kind (voice, chatbot, coding), a flat plan, and one of five
  behaviours: steady, quiet, ramping, spiky, or quiet until it takes off late
  in the month. Voice customers are quiet at weekends. 396 of the 3,000 end
  the month at 1.5 times their price or more.
- **What a forecast sees.** A snapshot on day N of the month: spend so far,
  the pace, the last 7 days' pace, the last 3 days against the days before,
  the day of the month, the price and the agent kind. Snapshots start on the
  4th, with 3 whole days behind them, and stop once the loss has happened.
- **Two baselines.** *Pace:* the month at the pace so far, against the price.
  *Week:* this week against last week. Each is scored exactly like the
  models.
- **Two models.** Logistic regression, and gradient-boosted trees (120 trees,
  depth 3).
- **Split by customer.** In each of 5 folds, the models are trained on some
  customers and tested on others, never on other days of the same customers.
  A test asserts that no customer is on both sides.
- **Same alert budget.** Every method flags exactly 10% of the test
  customers, the ones it is surest about. A customer is flagged on the first
  day their score reaches the method's threshold.
- **What counts.** A losing customer flagged at least 7 days before the loss,
  while it is still cheap to fix.
- **A fresh check.** The shipped model, fitted on all 3,000, is scored once on
  3,000 customers from another seed that were never looked at while it was
  built.
- **What ships.** The model ships only if it beats the best baseline on
  week-early catches in both the folds and the fresh set, with precision no
  lower. Otherwise the baseline ships.

`make ml` printed:

```
Held-out customers (5 folds, split by customer):
method                                 flagged  lost  precision  recall  ≥ a week early  median days early
Baseline: month at the pace so far         300   195      65.0%   49.2%      155 ( 39%)                 20
Baseline: this week vs last week           300   114      38.0%   28.8%       41 ( 10%)                  5
Model: logistic regression                 300   169      56.3%   42.7%      158 ( 40%)                 22
Model: boosted trees                       300   203      67.7%   51.3%      202 ( 51%)                 21

Fresh customers (seed 2027, never seen while developing):
method                                 flagged  lost  precision  recall  ≥ a week early  median days early
Baseline: month at the pace so far         300   194      64.7%   47.0%      150 ( 36%)                 20
Baseline: this week vs last week           300   126      42.0%   30.5%       33 (  8%)                  4
Model: logistic regression                 300   177      59.0%   42.9%      167 ( 40%)                 22
Model: boosted trees                       300   216      72.0%   52.3%      212 ( 51%)                 21
```

![Precision and early warnings for each method](docs/forecast-eval.png)

**The boosted trees ship.** At the same budget, they warned 202 losing
customers a week or more ahead, against the pace rule's 155 (212 against 150
on the fresh set). Read the margins plainly:

- **Precision is barely better:** 67.7% against 65.0% in the folds. About a
  third of the trees' warnings are still about customers who end the month
  fine. The real gain is in catching more losses early.
- **The pace rule is a strong baseline.** It is one line of arithmetic, and
  logistic regression did not beat it on precision. "This week vs last week"
  was far behind.
- **The first try lost.** Trained to predict "will lose" and scored on any
  warning before the loss, the trees caught more losses (290 against 195),
  but warned a median of 4 days ahead against the rule's 20. That is not the
  promise on the landing. The target was changed to "will lose, and the loss
  is at least a week away", all four methods were scored on week-early
  catches, and the fresh seed was set aside to check the result once.

### In the product

- The model is exported to `core/src/forecast-model.json`: the trees, the
  threshold and the evaluation. `core/src/forecast.ts` scores it in
  TypeScript, so the API and the demo in your browser forecast with no Python.
  `core/test/forecast.test.ts` holds the TypeScript scores to the Python ones
  on 180 fixed snapshots.
- A warning stands from the first day the model gives it, as the evaluation
  counts it. The model learned to warn a week ahead, so its score falls as a
  loss gets close, and the warning must not fall with it. It lapses when the
  month, at the recent pace, no longer heads past the price.
- Only customers on a flat plan are forecast. A price that grows with use
  isn't the loss this model learned.
- The projection, "will cost you $400", is the cost so far plus the last 7
  days' pace for the rest of the month. It is arithmetic, not the model.
- `GET /admin/forecasts?asOf=2026-12-10` gives the forecast as of the start of
  a day, from the whole days before it.
- The synthetic months have no setup costs. A big one-off early in the month,
  such as a site re-read on the 1st, can draw a warning that lapses within
  days.

```sh
make ml        # uv: synthetic data, both baselines, both models, the table, the chart, the model file
make ml.test   # the generator, the baselines, the split, the export
```

`make ml` needs [uv](https://docs.astral.sh/uv/) and a laptop CPU, no GPU. It
writes the same files every time.

## Self-hosting

Meter runs from the same `docker-compose.yml` on your own server: the
dashboard, the API, Postgres, Redis and a local S3-compatible store. Copy
`.env.example` to `.env` and set your values. In production the server refuses to start with the local admin key or with demo seeding on.

| Variable | Purpose |
| --- | --- |
| `NODE_ENV=production` | Enables the key checks |
| `ADMIN_API_KEY` | The dashboard's sign-in and the admin routes' key. A long random value |
| `SEED_DEMO=false` | No demo customers |
| `DATABASE_URL` | Your Postgres |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET_ID`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | Where invoice and report files go: any S3-compatible service (below) |
| `SITE_URL` | Where people reach the dashboard, for the landing's canonical and link-preview tags |
| `HOOK_SECRET` | Signs lever calls and webhooks; at least 24 characters |
| `HOOK_PRIVATE_HOSTS` | Private hosts Meter may call, comma-separated, or `none` (the default) |
| `ALLOWED_URLS` | Browser origins allowed to call the API directly. The dashboard uses `/api` on its own origin |
| `WEB_PORT`, `API_PORT`, `DB_PORT`, `REDIS_PORT`, `STORAGE_PORT` | Host ports, all bound to localhost: 3181, 5180, 5181, 5182, 5183 |

The collector has its own variables, listed [above](#or-through-the-collector).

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

### Building from source

The compose file builds everything. To build and test outside Docker you need
Node 22 and pnpm 10:

```sh
pnpm install --frozen-lockfile
cp backend/.env.example backend/.env
cp dashboard/.env.example dashboard/.env   # the build needs SITE_URL
pnpm build
pnpm test
```

Every setting is required: a missing one stops the build or the server with
its name, rather than taking a default.

## API reference

Swagger UI is at `http://localhost:5180/docs`, and the OpenAPI document at
`/docs-json`. Every route is under `/api/v1`.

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
| `POST /check` | customer | Before new work: `ok`, `go_cheap` or `hand_off`, with a reason. See [Caps](#caps-and-the-check) |
| `GET /admin/caps`, `GET`/`PUT`/`DELETE /admin/customers/:id/cap` | admin | Every capped customer and where they stand; one customer's cap |
| `GET`/`PUT /admin/levers`, `PATCH /admin/levers/:key` | admin | What your app lets Meter change, and switching one off |
| `GET /admin/customers/:id/levers`, `POST .../levers/:key` | admin | A customer's levers, and pulling one: Meter asks your app, signed |
| `DELETE /admin/lever-pulls/:id` | admin | Undo a pull: Meter asks your app to put the value back |
| `GET`/`PUT /admin/settings` | admin | The webhook URL for changes of state, and your name on the buyer page |
| `GET /admin/forecasts?asOf=` | admin | Customers the model expects to cost far more than they pay by month end. Predictions. See [The forecast](#the-forecast) |
| `GET`/`PUT`/`DELETE /admin/customers/:id/watch` | admin | Tell me when a customer's cost this month passes an amount: a webhook, once a month |
| `POST`/`GET`/`DELETE /admin/customers/:id/buyer-link`, `GET .../buyer-view` | admin | Make, replace, check or revoke a customer's link, and see their page |
| `GET /buyer` | buyer link | The customer's own month, with the token in `x-buyer-token`. No cost, margin or provider |
| `POST /usage/billing/:customerId` | admin | Close the period. A waiting plan change starts with the new period |
| `DELETE /usage/:customerId` | admin | Delete the open period's events and their cost lines. Invoices, reports and their files stay |

## Tests

```sh
make test
```

Starts the stack with the test receiver, then runs the unit tests, the API tests and the browser tests against it.

The API and browser tests run against one stack, named once. `scripts/stack.mjs`
reads its ports from Docker and prints them before anything runs:

```sh
pnpm test:api                       # the stack `docker compose up` made here
METER_STACK=other pnpm test:api     # another compose project (`docker compose ls`)
TEST_API_URL=http://127.0.0.1:5180/api/v1 pnpm test:api   # not compose: give the URLs
```

The lever and webhook tests need the receiver, a stand-in for your app that
records what Meter sends, and an API that trusts it: `make up.test`, which runs
`HOOK_PRIVATE_HOSTS=receiver docker compose --profile test up --build -d --wait`.
Out of the box `HOOK_PRIVATE_HOSTS` is `none`: a self-hosted Meter calls no
private address until you name one. If the stack
was seeded from an older demo data set than this checkout, the parity test
says so and stops. The browser tests use the seeded demo: the calculator, a losing customer, an action and its Undo, a customer's timeline, and the phone layout; the demo with no server, offline, across a reload and through Reset; and the landing with JavaScript off. One API test checks that the demo in the browser and the seeded API give every demo customer the same margins. Caps and the check are tested with concurrent requests at the edge of a cap; signing against the published snippet, with tampered and replayed requests; refused URLs on 127.0.0.1, 10.x, 169.254.169.254 and names that resolve inside; and the buyer's raw JSON for any cost key. The forecast is tested at every layer: pytest for the generator (seeded), the baselines, the split (no customer on both sides) and the export; TypeScript against the Python scores; the API with a climbing customer and a steady one; and the card in the demo and the console, with Cap, its Undo and a phone. Pricing, cost and cap math, and period dates, have unit tests. Duplicate rejection, auth, closing a period and deleting usage are tested over HTTP against the running service and its Postgres.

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

## Current limits

- Periods are closed by an admin call. There is no scheduler. An early close dates the invoice to the month end, and later usage goes to the next month's period. Every close bills the full base fee.
- Events count toward the period that is open when they arrive, whatever their `timestamp`. Monthly margins go by `timestamp`.
- No payment provider is connected.
- One key per customer, with no rotation or revocation.
- Plans can be added but not edited. A customer can be moved to another plan from their next period.
- Workers run inside the API process.
- TLS is left to a reverse proxy.
- Caps count money or events over the calendar month. A cap on the messages within one chat isn't built.
- The buyer page shows one month, the current one.
- The forecast has only been trained and measured on synthetic customers, on flat plans.
- One founder per install. The dashboard signs in with one admin key; there are no user accounts.
- One collector sends for one customer key. Run one per customer, or call the API directly.

## Stack

NestJS, TypeScript, Drizzle ORM, PostgreSQL, Redis, Bull, SeaweedFS, Docker Compose. The collector is Go, standard library only.

## License

MIT. See [LICENSE](LICENSE). The dashboard's typeface, Instrument Sans, is
under the SIL Open Font License 1.1: see
[dashboard/src/fonts/OFL.txt](dashboard/src/fonts/OFL.txt).
