import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTableCreator,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const usageEventTypeEnum = pgEnum('usage_event_type', [
  'API_CALL',
  'STORAGE',
  'DATA_TRANSFER',
  'COMPUTE',
  'TOKENS',
]);

export const agentKindEnum = pgEnum('agent_kind', [
  'voice',
  'chatbot',
  'image',
  'coding',
  'support',
  'other',
]);
// setup: making the agent ready (docs embedded, pages re-read).
// running: serving customers (calls, chats, images, runs).
export const costKindEnum = pgEnum('cost_kind', ['setup', 'running']);
export const outcomeEnum = pgEnum('outcome', [
  'booked',
  'resolved',
  'failed',
  'none',
]);

export const createTable = pgTableCreator((name) => `${name}`);

// One agent the founder sells (a voice agent, a chatbot). Customers and plans
// belong to an agent.
export const agents = createTable('agents', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  kind: agentKindEnum('kind').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// A customer organisation. It authenticates with an API key, stored hashed.
export const customers = createTable('customers', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  agentId: uuid('agent_id')
    .notNull()
    .references(() => agents.id, { onDelete: 'cascade' }),
  planId: uuid('plan_id')
    .notNull()
    .references(() => billingPlans.id),
  // a plan change waiting for the next period: the current one is never repriced
  nextPlanId: uuid('next_plan_id').references(() => billingPlans.id),
  apiKeyHash: text('api_key_hash').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow(),
});

// Usage Events - Core table for tracking usage
export const usageEvents = createTable(
  'usage_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    // idempotency key chosen by the sender
    eventId: text('event_id').notNull(),
    eventType: usageEventTypeEnum('event_type').notNull(),
    units: numeric('units', { precision: 15, scale: 2 }).notNull(),
    timestamp: timestamp('timestamp').defaultNow(),
    metadata: jsonb('metadata'),
    serviceId: text('service_id'),
    outcome: outcomeEnum('outcome').notNull().default('none'),
    durationMs: integer('duration_ms'),
    // the sender's own id for the run, to find it in their logs
    traceId: text('trace_id'),
    // set when the period holding this event is closed
    invoiceId: uuid('invoice_id'),
  },
  (table) => ({
    eventIdPerCustomer: uniqueIndex('usage_events_customer_event_id').on(
      table.customerId,
      table.eventId,
    ),
  }),
);

// The customer's open billing period. Totals are not kept here: they are
// summed from the events at read and at close, so ingest never waits on a
// per-customer row lock.
export const customerUsageSummaries = createTable('usage_summaries', {
  customerId: uuid('customer_id')
    .primaryKey()
    .references(() => customers.id, {
      onDelete: 'cascade',
    }),
  currentPeriodStart: timestamp('current_period_start').notNull(),
  currentPeriodEnd: timestamp('current_period_end').notNull(),
  lastUpdated: timestamp('last_updated').$onUpdate(() => new Date()),
});

// Billing Plans
export const billingPlans = createTable(
  'billing_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    name: text('name'),
    // the plan's key within its agent, e.g. BASIC
    tier: text('tier').notNull(),
    description: text('description'),
    baseFee: numeric('base_fee', { precision: 10, scale: 2 }),
    includedUnits: integer('included_units'),
    overageRate: numeric('overage_rate', { precision: 10, scale: 4 }),
    includedTokens: integer('included_tokens').notNull().default(0),
    tokenOveragePerMillion: numeric('token_overage_per_million', {
      precision: 10,
      scale: 4,
    })
      .notNull()
      .default('0'),
    isActive: boolean('is_active'),
  },
  (table) => ({
    tierPerAgent: uniqueIndex('billing_plans_agent_tier').on(
      table.agentId,
      table.tier,
    ),
  }),
);

// A unit price for a cost item, in force from effectiveFrom until a later
// row for the same item. Rows are added, never changed, so past costs stay.
export const prices = createTable(
  'prices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    item: text('item').notNull(),
    unit: text('unit').notNull(),
    unitPrice: numeric('unit_price', { precision: 18, scale: 9 }).notNull(),
    effectiveFrom: timestamp('effective_from').notNull(),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => ({
    itemFrom: uniqueIndex('prices_item_effective_from').on(
      table.item,
      table.effectiveFrom,
    ),
  }),
);

// What one event cost the founder, one row per provider charge. The price
// and its date are copied in when the line is costed.
export const costLines = createTable(
  'cost_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    usageEventId: uuid('usage_event_id')
      .notNull()
      .references(() => usageEvents.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    item: text('item').notNull(),
    kind: costKindEnum('kind').notNull(),
    units: numeric('units', { precision: 20, scale: 6 }),
    amount: numeric('amount', { precision: 18, scale: 6 }).notNull(),
    priceId: uuid('price_id').references(() => prices.id),
    unitPrice: numeric('unit_price', { precision: 18, scale: 9 }),
    priceEffectiveFrom: timestamp('price_effective_from'),
  },
  (table) => ({
    position: uniqueIndex('cost_lines_event_position').on(
      table.usageEventId,
      table.position,
    ),
  }),
);

export const reports = createTable('reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: uuid('customer_id').references(() => customers.id, {
    onDelete: 'cascade',
  }),
  jobId: text('jobId'),
  status: text('status').default('PENDING'),
  format: text('format').default('PDF'),
  startDate: timestamp('start_date'),
  endDate: timestamp('end_date'),
  createdAt: timestamp('created_at').defaultNow(),
  completedAt: timestamp('completed_at'),
  filePath: text('file_path'),
  error: text('error'),
});

// One invoice per closed billing period. Usage totals and plan prices are
// copied in at close time, so later plan changes do not rewrite history.
export const invoices = createTable('invoices', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => customers.id, { onDelete: 'cascade' }),
  status: text('status').notNull().default('PENDING'),
  periodStart: timestamp('period_start').notNull(),
  periodEnd: timestamp('period_end').notNull(),
  totalUnits: numeric('total_units', { precision: 15, scale: 2 }).notNull(),
  totalTokens: numeric('total_tokens', { precision: 20, scale: 0 }).notNull(),
  plan: jsonb('plan').notNull(),
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
  fileKey: text('file_key'),
  error: text('error'),
  createdAt: timestamp('created_at').defaultNow(),
  issuedAt: timestamp('issued_at'),
});

export const invoiceLines = createTable(
  'invoice_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    kind: text('kind').notNull(),
    description: text('description').notNull(),
    quantity: numeric('quantity', { precision: 20, scale: 2 }),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  },
  (table) => ({
    position: uniqueIndex('invoice_lines_invoice_position').on(
      table.invoiceId,
      table.position,
    ),
  }),
);

// ===== Relations =====
export const customersRelations = relations(customers, ({ one, many }) => ({
  usageEvents: many(usageEvents),
  usageSummary: one(customerUsageSummaries, {
    fields: [customers.id],
    references: [customerUsageSummaries.customerId],
  }),
  reports: many(reports),
  invoices: many(invoices),
}));

export const usageEventsRelations = relations(usageEvents, ({ one }) => ({
  customer: one(customers, {
    fields: [usageEvents.customerId],
    references: [customers.id],
  }),
}));

export const customerUsageSummariesRelations = relations(
  customerUsageSummaries,
  ({ one }) => ({
    customer: one(customers, {
      fields: [customerUsageSummaries.customerId],
      references: [customers.id],
    }),
  }),
);

export const reportsRelations = relations(reports, ({ one }) => ({
  customer: one(customers, {
    fields: [reports.customerId],
    references: [customers.id],
  }),
}));

export const invoicesRelations = relations(invoices, ({ many }) => ({
  lines: many(invoiceLines),
}));

export const invoiceLinesRelations = relations(invoiceLines, ({ one }) => ({
  invoice: one(invoices, {
    fields: [invoiceLines.invoiceId],
    references: [invoices.id],
  }),
}));

// "Leave it for now" on a customer in Needs you, for one month.
export const needDismissals = createTable(
  'need_dismissals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    month: text('month').notNull(),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => ({
    customerMonth: uniqueIndex('need_dismissals_customer_month').on(
      table.customerId,
      table.month,
    ),
  }),
);

// What the founder's providers actually billed for a month, to check
// Meter's cost total against.
export const providerBills = createTable('provider_bills', {
  month: text('month').primaryKey(),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// ---------- the brake ----------

export const capMeasureEnum = pgEnum('cap_measure', ['money', 'events']);
export const decisionEnum = pgEnum('decision', ['ok', 'go_cheap', 'hand_off']);

// One cap per customer. Shares are of the limit: 0.8 turns go_cheap at 80 %.
export const customerCaps = createTable('customer_caps', {
  customerId: uuid('customer_id')
    .primaryKey()
    .references(() => customers.id, { onDelete: 'cascade' }),
  measure: capMeasureEnum('measure').notNull(),
  limit: numeric('limit', { precision: 14, scale: 2 }).notNull(),
  goCheapAt: numeric('go_cheap_at', { precision: 5, scale: 4 }).notNull(),
  handOffAt: numeric('hand_off_at', { precision: 5, scale: 4 }).notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// A session's answer is fixed when it starts: it is never told to stop.
export const capSessions = createTable(
  'cap_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').notNull(),
    decision: decisionEnum('decision').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => ({
    customerSession: uniqueIndex('cap_sessions_customer_session').on(
      table.customerId,
      table.sessionId,
    ),
  }),
);

// Where each customer stood last time Meter looked, so a change is noticed once.
export const customerDecisions = createTable('customer_decisions', {
  customerId: uuid('customer_id')
    .primaryKey()
    .references(() => customers.id, { onDelete: 'cascade' }),
  decision: decisionEnum('decision').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// Every change of state: shown on the timeline, and sent to the founder's webhook.
export const capChanges = createTable('cap_changes', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => customers.id, { onDelete: 'cascade' }),
  from: decisionEnum('from').notNull(),
  to: decisionEnum('to').notNull(),
  spent: numeric('spent', { precision: 14, scale: 6 }).notNull(),
  at: timestamp('at').defaultNow().notNull(),
  deliveredAt: timestamp('delivered_at'),
  attempts: integer('attempts').default(0).notNull(),
  lastError: text('last_error'),
});

// ---------- the forecast's watch ----------

// "Tell me if they pass $99": one amount per customer, checked as events arrive.
export const costWatches = createTable('cost_watches', {
  customerId: uuid('customer_id')
    .primaryKey()
    .references(() => customers.id, { onDelete: 'cascade' }),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// A watch passed: once per customer and month, and sent to the founder's webhook.
export const watchAlerts = createTable(
  'watch_alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    month: text('month').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    spent: numeric('spent', { precision: 14, scale: 6 }).notNull(),
    at: timestamp('at').defaultNow().notNull(),
    deliveredAt: timestamp('delivered_at'),
    attempts: integer('attempts').default(0).notNull(),
    lastError: text('last_error'),
  },
  (table) => ({
    customerMonth: uniqueIndex('watch_alerts_customer_month').on(
      table.customerId,
      table.month,
    ),
  }),
);

// ---------- levers ----------

export const leverKeyEnum = pgEnum('lever_key', ['model', 'reread', 'pause']);
export const leverPullStatusEnum = pgEnum('lever_pull_status', [
  'done',
  'failed',
  'undone',
]);

// What the founder's app said Meter may change, and where to ask for it.
export const levers = createTable('levers', {
  key: leverKeyEnum('key').primaryKey(),
  url: text('url').notNull(),
  enabled: boolean('enabled').default(true).notNull(),
  declaredAt: timestamp('declared_at').defaultNow(),
});

// Each time Meter asked the founder's app to move a lever, and each Undo.
export const leverPulls = createTable('lever_pulls', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => customers.id, { onDelete: 'cascade' }),
  lever: leverKeyEnum('lever').notNull(),
  from: text('from').notNull(),
  to: text('to').notNull(),
  status: leverPullStatusEnum('status').notNull(),
  error: text('error'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  undoneAt: timestamp('undone_at'),
});

// Install-wide settings the founder sets: the webhook URL and the brand on buyer pages.
export const settings = createTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// ---------- the buyer page ----------

// One live link per customer. Only a hash is kept; replacing it kills the old one.
export const buyerLinks = createTable('buyer_links', {
  customerId: uuid('customer_id')
    .primaryKey()
    .references(() => customers.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
