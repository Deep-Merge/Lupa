ALTER TABLE "settings" ADD COLUMN "role_access" jsonb DEFAULT '{}'::jsonb NOT NULL;
