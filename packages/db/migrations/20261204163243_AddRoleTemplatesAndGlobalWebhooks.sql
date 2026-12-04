CREATE TABLE IF NOT EXISTS "role_template" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"publicId" varchar(12) NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" text,
	"permissions" jsonb NOT NULL,
	"isDefault" boolean DEFAULT false NOT NULL,
	"createdBy" uuid,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp,
	"deletedAt" timestamp,
	CONSTRAINT "role_template_publicId_unique" UNIQUE("publicId")
);
--> statement-breakpoint
ALTER TABLE "role_template" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace_webhooks" ALTER COLUMN "workspaceId" DROP NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "role_template" ADD CONSTRAINT "role_template_createdBy_user_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
