CREATE TYPE "public"."bill_doc_type" AS ENUM('BILL', 'EINVOICE');--> statement-breakpoint
CREATE TYPE "public"."commitment_status" AS ENUM('PENDING', 'KEPT', 'BROKEN', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "collection_commitments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bill_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"contact_date" date NOT NULL,
	"promised_date" date NOT NULL,
	"amount" numeric(18, 2) DEFAULT '0' NOT NULL,
	"owner_id" uuid,
	"status" "commitment_status" DEFAULT 'PENDING' NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "doc_type" "bill_doc_type" DEFAULT 'BILL' NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "tax_base" numeric(18, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "vat" numeric(18, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "due_date" date;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "issued_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "retefuente" numeric(18, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "reteica" numeric(18, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "reteiva" numeric(18, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "reversal_date" date;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "original_status" "payment_status";--> statement-breakpoint
ALTER TABLE "collection_commitments" ADD CONSTRAINT "collection_commitments_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_commitments" ADD CONSTRAINT "collection_commitments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_commitments" ADD CONSTRAINT "collection_commitments_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_commitments" ADD CONSTRAINT "collection_commitments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commitments_bill_idx" ON "collection_commitments" USING btree ("bill_id");--> statement-breakpoint
-- Existing bills: no VAT recorded, so the whole value is the base; the due date comes from the instalment.
UPDATE "bills" b SET "tax_base" = b."amount", "due_date" = i."due_date",
  "issued_at" = CASE WHEN b."status" <> 'DRAFT' THEN b."created_at" END
  FROM "instalments" i WHERE i."id" = b."instalment_id";--> statement-breakpoint
-- The single withholding becomes Retefuente.
UPDATE "payments" SET "retefuente" = "withholding";--> statement-breakpoint
-- Reversed payments: dated on their reversal day; they had been confirmed.
UPDATE "payments" SET "reversal_date" = ("reversed_at" AT TIME ZONE 'America/Bogota')::date, "original_status" = 'CONFIRMED'
  WHERE "status" = 'REVERSED' AND "reversed_at" IS NOT NULL;
