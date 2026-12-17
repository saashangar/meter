DO $$ BEGIN
 CREATE TYPE "public"."pricing_tier" AS ENUM('FREE', 'BASIC', 'PRO', 'ENTERPRISE');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 CREATE TYPE "public"."usage_event_type" AS ENUM('API_CALL', 'STORAGE', 'DATA_TRANSFER', 'COMPUTE', 'TOKENS');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "billing_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text,
	"tier" "pricing_tier",
	"description" text,
	"base_fee" numeric(10, 2),
	"included_units" integer,
	"overage_rate" numeric(10, 4),
	"included_tokens" integer DEFAULT 0 NOT NULL,
	"token_overage_per_million" numeric(10, 4) DEFAULT '0' NOT NULL,
	"is_active" boolean,
	CONSTRAINT "billing_plans_tier_unique" UNIQUE("tier")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "usage_summaries" (
	"customer_id" uuid PRIMARY KEY NOT NULL,
	"current_period_start" timestamp NOT NULL,
	"current_period_end" timestamp NOT NULL,
	"total_units" numeric(15, 2) NOT NULL,
	"total_tokens" numeric(20, 0) DEFAULT '0' NOT NULL,
	"last_updated" timestamp
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"plan" "pricing_tier" NOT NULL,
	"api_key_hash" text NOT NULL,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "customers_api_key_hash_unique" UNIQUE("api_key_hash")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "invoice_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" text NOT NULL,
	"description" text NOT NULL,
	"quantity" numeric(20, 2),
	"amount" numeric(12, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"period_start" timestamp NOT NULL,
	"period_end" timestamp NOT NULL,
	"total_units" numeric(15, 2) NOT NULL,
	"total_tokens" numeric(20, 0) NOT NULL,
	"plan" jsonb NOT NULL,
	"total_amount" numeric(12, 2) NOT NULL,
	"file_key" text,
	"error" text,
	"created_at" timestamp DEFAULT now(),
	"issued_at" timestamp
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid,
	"jobId" text,
	"status" text DEFAULT 'PENDING',
	"format" text DEFAULT 'PDF',
	"start_date" timestamp,
	"end_date" timestamp,
	"created_at" timestamp DEFAULT now(),
	"completed_at" timestamp,
	"file_path" text,
	"error" text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"event_id" text NOT NULL,
	"event_type" "usage_event_type" NOT NULL,
	"units" numeric(15, 2) NOT NULL,
	"timestamp" timestamp DEFAULT now(),
	"metadata" jsonb,
	"service_id" text,
	"invoice_id" uuid
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "usage_summaries" ADD CONSTRAINT "usage_summaries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "reports" ADD CONSTRAINT "reports_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "usage_events" ADD CONSTRAINT "usage_events_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "invoice_lines_invoice_position" ON "invoice_lines" USING btree ("invoice_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "usage_events_customer_event_id" ON "usage_events" USING btree ("customer_id","event_id");