CREATE TABLE IF NOT EXISTS "need_dismissals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"month" text NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "provider_bills" (
	"month" text PRIMARY KEY NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "next_plan_id" uuid;--> statement-breakpoint
ALTER TABLE "usage_events" ADD COLUMN "duration_ms" integer;--> statement-breakpoint
ALTER TABLE "usage_events" ADD COLUMN "trace_id" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "need_dismissals" ADD CONSTRAINT "need_dismissals_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "need_dismissals_customer_month" ON "need_dismissals" USING btree ("customer_id","month");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "customers" ADD CONSTRAINT "customers_next_plan_id_billing_plans_id_fk" FOREIGN KEY ("next_plan_id") REFERENCES "public"."billing_plans"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
