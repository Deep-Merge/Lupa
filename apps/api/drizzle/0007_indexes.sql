CREATE INDEX "bills_status_due_idx" ON "bills" USING btree ("status","due_date");--> statement-breakpoint
CREATE INDEX "licences_status_end_idx" ON "licences" USING btree ("status","end_date");--> statement-breakpoint
CREATE INDEX "orders_status_request_idx" ON "orders" USING btree ("status","request_date");--> statement-breakpoint
CREATE INDEX "payments_project_date_idx" ON "payments" USING btree ("project_id","date");--> statement-breakpoint
CREATE INDEX "project_members_user_idx" ON "project_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "projects_company_status_idx" ON "projects" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "tasks_status_due_idx" ON "tasks" USING btree ("status","due_date");--> statement-breakpoint
CREATE INDEX "tickets_status_target_idx" ON "tickets" USING btree ("status","target_date");