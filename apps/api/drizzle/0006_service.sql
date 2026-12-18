CREATE TYPE "public"."alert_event" AS ENUM('RECEIVABLES', 'TASKS', 'LICENCES', 'ORDERS', 'COMMITMENTS');--> statement-breakpoint
CREATE TYPE "public"."licence_period" AS ENUM('MONTHLY', 'QUARTERLY', 'ANNUAL', 'ONE_TIME');--> statement-breakpoint
CREATE TYPE "public"."licence_renewal" AS ENUM('MANUAL', 'PLANNED', 'NON_RENEWABLE');--> statement-breakpoint
CREATE TYPE "public"."licence_status" AS ENUM('ACTIVE', 'SUSPENDED', 'EXPIRED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."ticket_status" AS ENUM('NEW', 'IN_PROGRESS', 'WAITING_CLIENT', 'RESOLVED', 'CLOSED', 'REOPENED');--> statement-breakpoint
CREATE TYPE "public"."ticket_type" AS ENUM('CORRECTIVE', 'PREVENTIVE', 'EVOLUTIVE', 'QUERY');--> statement-breakpoint
CREATE TABLE "alert_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"event" "alert_event" NOT NULL,
	"days" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "licences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"product" text NOT NULL,
	"provider" text,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"currency" "currency" NOT NULL,
	"price" numeric(18, 2) DEFAULT '0' NOT NULL,
	"period" "licence_period" DEFAULT 'ANNUAL' NOT NULL,
	"renewal" "licence_renewal" DEFAULT 'MANUAL' NOT NULL,
	"status" "licence_status" DEFAULT 'ACTIVE' NOT NULL,
	"owner_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_reads" (
	"user_id" uuid NOT NULL,
	"key" text NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_reads_user_id_key_pk" PRIMARY KEY("user_id","key")
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"number" text NOT NULL,
	"subject" text NOT NULL,
	"type" "ticket_type" DEFAULT 'CORRECTIVE' NOT NULL,
	"priority" "task_priority" DEFAULT 'MEDIUM' NOT NULL,
	"status" "ticket_status" DEFAULT 'NEW' NOT NULL,
	"owner_id" uuid,
	"opened_at" date NOT NULL,
	"target_date" date,
	"sla_response_hours" integer DEFAULT 4 NOT NULL,
	"sla_resolution_hours" integer DEFAULT 24 NOT NULL,
	"detail" text,
	"solution" text,
	"resolved_at" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "licences" ADD CONSTRAINT "licences_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "licences" ADD CONSTRAINT "licences_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_reads" ADD CONSTRAINT "notification_reads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "licences_project_idx" ON "licences" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "tickets_project_idx" ON "tickets" USING btree ("project_id");--> statement-breakpoint
INSERT INTO "alert_rules" ("name", "event", "days", "active") VALUES
	('Cuentas de cobro vencidas', 'RECEIVABLES', 0, true),
	('Cuentas de cobro por vencer', 'RECEIVABLES', 15, true),
	('Tareas vencidas', 'TASKS', 0, true),
	('Renovación de licencias', 'LICENCES', 90, true),
	('Órdenes por aprobar', 'ORDERS', 0, true),
	('Promesas de pago incumplidas', 'COMMITMENTS', 0, true);
