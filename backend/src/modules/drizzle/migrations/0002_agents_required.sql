ALTER TABLE "billing_plans" ALTER COLUMN "agent_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ALTER COLUMN "agent_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ALTER COLUMN "plan_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "usage_summaries" DROP COLUMN IF EXISTS "total_units";--> statement-breakpoint
ALTER TABLE "usage_summaries" DROP COLUMN IF EXISTS "total_tokens";--> statement-breakpoint
ALTER TABLE "customers" DROP COLUMN IF EXISTS "plan";