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
