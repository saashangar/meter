COMPOSE := docker compose

up:
	$(COMPOSE) up --build -d --wait

# the stack plus the receiver the lever and webhook tests call
up.test:
	$(COMPOSE) --profile test up --build -d --wait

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
