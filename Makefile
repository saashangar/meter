COMPOSE := docker compose
GO ?= go
COLLECTOR_TARGETS := linux-amd64 linux-arm64 darwin-amd64 darwin-arm64

up:
	$(COMPOSE) up --build -d --wait

# the stack plus the receiver the lever and webhook tests call, which the API
# is told to trust
up.test:
	HOOK_PRIVATE_HOSTS=receiver $(COMPOSE) --profile test up --build -d --wait

down:
	$(COMPOSE) down

down.v:
	$(COMPOSE) down -v

ps:
	$(COMPOSE) ps

logs:
	$(COMPOSE) logs -f

# Unit tests, then the API and browser tests against the running stack.
test: up.test
	pnpm install --frozen-lockfile
	pnpm test
	pnpm test:api
	pnpm test:e2e

# The collector: a static binary per target in collector/dist.
collector: $(addprefix collector-,$(COLLECTOR_TARGETS))
	ls -l collector/dist

collector-%:
	cd collector && CGO_ENABLED=0 GOOS=$(word 1,$(subst -, ,$*)) GOARCH=$(word 2,$(subst -, ,$*)) \
	  $(GO) build -trimpath -ldflags "-s -w" -o dist/collector-$* .

# The collector's unit tests, with the race detector.
collector.test:
	cd collector && $(GO) vet ./... && $(GO) test -race -count=1 ./...

# Events a second into the collector, and the intake latency, printed.
bench:
	cd collector && $(GO) test -run '^$$' -bench Intake -benchtime 50000x .

# the forecast: synthetic data, the baselines, the model, the evaluation; CPU only.
# Writes core/src/forecast-model.json, ml/out/metrics.json and docs/forecast-eval.png.
ml:
	cd ml && uv sync --frozen && uv run python -m meter_ml.train

ml.test:
	cd ml && uv sync --frozen && uv run pytest -q

.PHONY: up up.test down down.v ps logs test collector collector.test bench ml ml.test
