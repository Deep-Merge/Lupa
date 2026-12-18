ALTER TYPE "public"."role" ADD VALUE 'PROJECT_LEAD';--> statement-breakpoint
ALTER TYPE "public"."role" ADD VALUE 'SALES';--> statement-breakpoint
ALTER TYPE "public"."role" ADD VALUE 'AUDITOR';--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"short_name" text NOT NULL,
	"tax_id" text NOT NULL,
	"city" text,
	"country" text DEFAULT 'Colombia' NOT NULL,
	"address" text,
	"email" text,
	"phone" text,
	"base_currency" "currency" DEFAULT 'COP' NOT NULL,
	"timezone" text DEFAULT 'America/Bogota' NOT NULL,
	"bill_prefix" text NOT NULL,
	"payment_term_days" integer DEFAULT 30 NOT NULL,
	"tax_info" text,
	"bank_info" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "clients_name_uq";--> statement-breakpoint
DROP INDEX "contracts_code_uq";--> statement-breakpoint
DROP INDEX "projects_code_uq";--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "team_members" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "company_id" uuid;--> statement-breakpoint
-- Existing data moves into the group's first company, built from the old one-row settings.
INSERT INTO "companies" ("name", "short_name", "tax_id", "city", "address", "email", "phone", "base_currency", "timezone", "bill_prefix")
SELECT 'Lupa Consultores S.A.S.', 'Lupa Consultores', coalesce(nullif(s."tax_id", ''), '901.555.123-8'), coalesce(s."city", 'Bogotá'), s."address", s."email", s."phone",
  coalesce(s."base_currency", 'COP'), coalesce(s."timezone", 'America/Bogota'), upper(coalesce(nullif(s."bill_prefix", ''), 'CC'))
FROM (SELECT 1) AS one LEFT JOIN "settings" s ON s."id" = 1;--> statement-breakpoint
UPDATE "clients" SET "company_id" = (SELECT "id" FROM "companies" LIMIT 1);--> statement-breakpoint
UPDATE "contracts" SET "company_id" = (SELECT "id" FROM "companies" LIMIT 1);--> statement-breakpoint
UPDATE "projects" SET "company_id" = (SELECT "id" FROM "companies" LIMIT 1);--> statement-breakpoint
UPDATE "audit_log" SET "company_id" = (SELECT "id" FROM "companies" LIMIT 1);--> statement-breakpoint
UPDATE "settings" SET "org_name" = 'Grupo Lupa' WHERE "id" = 1 AND "org_name" IN ('Lupa', 'Lupa Consultores S.A.S.');--> statement-breakpoint
ALTER TABLE "clients" ALTER COLUMN "company_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "contracts" ALTER COLUMN "company_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "company_id" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "companies_tax_id_uq" ON "companies" USING btree (regexp_replace("tax_id", '[^0-9]', '', 'g'));--> statement-breakpoint
CREATE UNIQUE INDEX "companies_prefix_uq" ON "companies" USING btree (upper("bill_prefix"));--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_company_idx" ON "audit_log" USING btree ("company_id","id");--> statement-breakpoint
CREATE INDEX "clients_company_idx" ON "clients" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "contracts_company_idx" ON "contracts" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "projects_company_idx" ON "projects" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "clients_name_uq" ON "clients" USING btree ("company_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "contracts_code_uq" ON "contracts" USING btree ("company_id",lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "projects_code_uq" ON "projects" USING btree ("company_id",lower("code"));