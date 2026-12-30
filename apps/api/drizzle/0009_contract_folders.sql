CREATE TYPE "public"."contract_engagement" AS ENUM('DIRECT', 'SUBCONTRACT');--> statement-breakpoint
CREATE TABLE "document_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid,
	"contract_id" uuid,
	"parent_id" uuid,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_folders_owner" CHECK (num_nonnulls("document_folders"."project_id", "document_folders"."contract_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "project_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "engagement" "contract_engagement" DEFAULT 'DIRECT' NOT NULL;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "beneficiary_id" uuid;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "parent_code" text;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "parent_amount" numeric(18, 2);--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "parent_currency" "currency";--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "contract_id" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "folder_id" uuid;--> statement-breakpoint
ALTER TABLE "document_folders" ADD CONSTRAINT "document_folders_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_folders" ADD CONSTRAINT "document_folders_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_folders" ADD CONSTRAINT "document_folders_parent_id_document_folders_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."document_folders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "document_folders_scope_name_uq" ON "document_folders" USING btree (coalesce("project_id", '00000000-0000-0000-0000-000000000000'::uuid),coalesce("contract_id", '00000000-0000-0000-0000-000000000000'::uuid),coalesce("parent_id", '00000000-0000-0000-0000-000000000000'::uuid),lower(btrim("name")));--> statement-breakpoint
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_beneficiary_id_clients_id_fk" FOREIGN KEY ("beneficiary_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_folder_id_document_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."document_folders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contracts_beneficiary_idx" ON "contracts" USING btree ("beneficiary_id");--> statement-breakpoint
CREATE INDEX "documents_contract_idx" ON "documents" USING btree ("contract_id");--> statement-breakpoint
CREATE INDEX "documents_folder_idx" ON "documents" USING btree ("folder_id");--> statement-breakpoint
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_engagement_check" CHECK (("contracts"."engagement" = 'DIRECT' AND "contracts"."beneficiary_id" IS NULL AND "contracts"."parent_code" IS NULL AND "contracts"."parent_amount" IS NULL AND "contracts"."parent_currency" IS NULL)
    OR ("contracts"."engagement" = 'SUBCONTRACT' AND "contracts"."beneficiary_id" IS NOT NULL AND "contracts"."beneficiary_id" <> "contracts"."client_id"
      AND (("contracts"."parent_amount" IS NULL AND "contracts"."parent_currency" IS NULL) OR ("contracts"."parent_amount" IS NOT NULL AND "contracts"."parent_amount" > 0 AND "contracts"."parent_currency" IS NOT NULL))));--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_owner" CHECK (num_nonnulls("documents"."project_id", "documents"."contract_id") = 1);