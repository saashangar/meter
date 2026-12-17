DO $$ BEGIN
 CREATE TYPE "public"."agent_kind" AS ENUM('voice', 'chatbot', 'image', 'coding', 'support', 'other');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 CREATE TYPE "public"."cost_kind" AS ENUM('setup', 'running');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 CREATE TYPE "public"."outcome" AS ENUM('booked', 'resolved', 'failed', 'none');
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"kind" "agent_kind" NOT NULL,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "agents_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "cost_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usage_event_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"item" text NOT NULL,
	"kind" "cost_kind" NOT NULL,
	"units" numeric(20, 6),
	"amount" numeric(18, 6) NOT NULL,
	"price_id" uuid,
	"unit_price" numeric(18, 9),
	"price_effective_from" timestamp
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "prices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item" text NOT NULL,
	"unit" text NOT NULL,
	"unit_price" numeric(18, 9) NOT NULL,
	"effective_from" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "billing_plans" DROP CONSTRAINT "billing_plans_tier_unique";--> statement-breakpoint
ALTER TABLE "billing_plans" ALTER COLUMN "tier" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "billing_plans" ALTER COLUMN "tier" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_plans" ADD COLUMN "agent_id" uuid;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "agent_id" uuid;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "plan_id" uuid;--> statement-breakpoint
ALTER TABLE "usage_events" ADD COLUMN "outcome" "outcome" DEFAULT 'none' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "cost_lines" ADD CONSTRAINT "cost_lines_usage_event_id_usage_events_id_fk" FOREIGN KEY ("usage_event_id") REFERENCES "public"."usage_events"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "cost_lines" ADD CONSTRAINT "cost_lines_price_id_prices_id_fk" FOREIGN KEY ("price_id") REFERENCES "public"."prices"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cost_lines_event_position" ON "cost_lines" USING btree ("usage_event_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "prices_item_effective_from" ON "prices" USING btree ("item","effective_from");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "billing_plans" ADD CONSTRAINT "billing_plans_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "customers" ADD CONSTRAINT "customers_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "customers" ADD CONSTRAINT "customers_plan_id_billing_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."billing_plans"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "billing_plans_agent_tier" ON "billing_plans" USING btree ("agent_id","tier");