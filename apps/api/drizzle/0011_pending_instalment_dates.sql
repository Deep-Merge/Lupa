ALTER TABLE "instalments" ALTER COLUMN "issue_date" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "instalments" ALTER COLUMN "due_date" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "instalments" ADD CONSTRAINT "instalments_schedule_check" CHECK (("instalments"."issue_date" is not null and "instalments"."due_date" is not null)
    or ("instalments"."status" in ('PLANNED', 'CANCELLED') and "instalments"."issue_date" is null and "instalments"."due_date" is null));