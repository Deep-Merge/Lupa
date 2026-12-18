CREATE TYPE "public"."engagement" AS ENUM('CONTRACTOR', 'EMPLOYEE', 'VENDOR', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('DRAFT', 'REQUESTED', 'APPROVED', 'SCHEDULED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."order_type" AS ENUM('INCOME', 'EXPENSE');--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"type" "order_type" NOT NULL,
	"number" text NOT NULL,
	"concept" text NOT NULL,
	"counterparty" text,
	"vendor_id" uuid,
	"team_member_id" uuid,
	"bill_id" uuid,
	"category" "expense_category",
	"amount" numeric(18, 2) DEFAULT '0' NOT NULL,
	"request_date" date NOT NULL,
	"scheduled_date" date,
	"status" "order_status" DEFAULT 'DRAFT' NOT NULL,
	"requested_by" uuid,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"reason" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid,
	"name" text NOT NULL,
	"tax_id" text,
	"category" text,
	"contact" text,
	"email" text,
	"phone" text,
	"payment_terms" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "status" SET DEFAULT 'PAID'::text;--> statement-breakpoint
-- Approved costs were paid; rejected ones never counted and become reversals dated on their own day.
UPDATE "expenses" SET "status" = CASE "status" WHEN 'APPROVED' THEN 'PAID' WHEN 'REJECTED' THEN 'REVERSED' ELSE "status" END;--> statement-breakpoint
DROP TYPE "public"."expense_status";--> statement-breakpoint
CREATE TYPE "public"."expense_status" AS ENUM('PENDING', 'PAID', 'REVERSED');--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "status" SET DEFAULT 'PAID'::"public"."expense_status";--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "status" SET DATA TYPE "public"."expense_status" USING "status"::"public"."expense_status";--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "vendor_id" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "order_id" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "reference" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "reversal_date" date;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "reversal_reason" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "order_id" uuid;--> statement-breakpoint
ALTER TABLE "team_members" ADD COLUMN "engagement" "engagement" DEFAULT 'CONTRACTOR' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_team_member_id_team_members_id_fk" FOREIGN KEY ("team_member_id") REFERENCES "public"."team_members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_project_idx" ON "orders" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "orders_bill_idx" ON "orders" USING btree ("bill_id");--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
UPDATE "expenses" SET "reversal_date" = "date", "reversal_reason" = 'Rechazado' WHERE "status" = 'REVERSED' AND "reversal_date" IS NULL;
