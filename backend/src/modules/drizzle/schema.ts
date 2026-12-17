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

// Enums
export const pricingTierEnum = pgEnum('pricing_tier', [
  'FREE',
  'BASIC',
  'PRO',
  'ENTERPRISE',
]);
// export const reportStatusEnum = pgEnum('report_status', [
//   'PENDING',
//   'PROCESSING',
//   'COMPLETED',
//   'FAILED',
// ]);
// export const reportFormatEnum = pgEnum('report_format', ['PDF', 'CSV', 'JSON']);
export const usageEventTypeEnum = pgEnum('usage_event_type', [
  'API_CALL',
  'STORAGE',
  'DATA_TRANSFER',
  'COMPUTE',
  'TOKENS',
]);

export const createTable = pgTableCreator((name) => `${name}`);

// A customer organisation. It authenticates with an API key, stored hashed.
export const customers = createTable('customers', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  plan: pricingTierEnum('plan').notNull(),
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

// User Usage Summary (Materialized view alternative)
export const customerUsageSummaries = createTable('usage_summaries', {
  customerId: uuid('customer_id')
    .primaryKey()
    .references(() => customers.id, {
      onDelete: 'cascade',
    }),
  currentPeriodStart: timestamp('current_period_start').notNull(),
  currentPeriodEnd: timestamp('current_period_end').notNull(),
  totalUnits: numeric('total_units', { precision: 15, scale: 2 }).notNull(),
  totalTokens: numeric('total_tokens', { precision: 20, scale: 0 })
    .notNull()
    .default('0'),
  lastUpdated: timestamp('last_updated').$onUpdate(() => new Date()),
});

// Billing Plans
export const billingPlans = createTable('billing_plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name'),
  tier: pricingTierEnum('tier').unique(),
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
});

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
