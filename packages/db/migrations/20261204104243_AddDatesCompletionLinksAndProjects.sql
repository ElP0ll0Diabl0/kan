CREATE TYPE "public"."project_status" AS ENUM('on_track', 'at_risk', 'off_track', 'on_hold', 'complete');--> statement-breakpoint
CREATE TYPE "public"."card_link_type" AS ENUM('blocks', 'relates_to', 'duplicates');--> statement-breakpoint
ALTER TYPE "public"."card_activity_type" ADD VALUE 'card.updated.startDate.added';--> statement-breakpoint
ALTER TYPE "public"."card_activity_type" ADD VALUE 'card.updated.startDate.updated';--> statement-breakpoint
ALTER TYPE "public"."card_activity_type" ADD VALUE 'card.updated.startDate.removed';--> statement-breakpoint
ALTER TYPE "public"."card_activity_type" ADD VALUE 'card.completed';--> statement-breakpoint
ALTER TYPE "public"."card_activity_type" ADD VALUE 'card.uncompleted';--> statement-breakpoint
ALTER TYPE "public"."card_activity_type" ADD VALUE 'card.updated.link.added';--> statement-breakpoint
ALTER TYPE "public"."card_activity_type" ADD VALUE 'card.updated.link.removed';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "card_link" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"publicId" varchar(12) NOT NULL,
	"type" "card_link_type" NOT NULL,
	"sourceCardId" bigint NOT NULL,
	"targetCardId" bigint NOT NULL,
	"createdBy" uuid,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"deletedAt" timestamp,
	"deletedBy" uuid,
	CONSTRAINT "card_link_publicId_unique" UNIQUE("publicId")
);
--> statement-breakpoint
ALTER TABLE "card_link" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "board" ADD COLUMN "isProject" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "board" ADD COLUMN "projectStatus" "project_status";--> statement-breakpoint
ALTER TABLE "board" ADD COLUMN "projectOwnerId" bigint;--> statement-breakpoint
ALTER TABLE "board" ADD COLUMN "projectStartDate" timestamp;--> statement-breakpoint
ALTER TABLE "board" ADD COLUMN "projectEndDate" timestamp;--> statement-breakpoint
ALTER TABLE "card_activity" ADD COLUMN "fromStartDate" timestamp;--> statement-breakpoint
ALTER TABLE "card_activity" ADD COLUMN "toStartDate" timestamp;--> statement-breakpoint
ALTER TABLE "card_activity" ADD COLUMN "relatedCardId" bigint;--> statement-breakpoint
ALTER TABLE "card_activity" ADD COLUMN "linkType" varchar(32);--> statement-breakpoint
ALTER TABLE "card" ADD COLUMN "startDate" timestamp;--> statement-breakpoint
ALTER TABLE "card" ADD COLUMN "completedAt" timestamp;--> statement-breakpoint
ALTER TABLE "card" ADD COLUMN "completedBy" uuid;--> statement-breakpoint
ALTER TABLE "list" ADD COLUMN "isDone" boolean DEFAULT false NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "card_link" ADD CONSTRAINT "card_link_sourceCardId_card_id_fk" FOREIGN KEY ("sourceCardId") REFERENCES "public"."card"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "card_link" ADD CONSTRAINT "card_link_targetCardId_card_id_fk" FOREIGN KEY ("targetCardId") REFERENCES "public"."card"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "card_link" ADD CONSTRAINT "card_link_createdBy_user_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "card_link" ADD CONSTRAINT "card_link_deletedBy_user_id_fk" FOREIGN KEY ("deletedBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "card_link_source_idx" ON "card_link" USING btree ("sourceCardId");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "card_link_target_idx" ON "card_link" USING btree ("targetCardId");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "card_link_unique_active_idx" ON "card_link" USING btree ("sourceCardId","targetCardId","type") WHERE "card_link"."deletedAt" IS NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "board" ADD CONSTRAINT "board_projectOwnerId_workspace_members_id_fk" FOREIGN KEY ("projectOwnerId") REFERENCES "public"."workspace_members"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "card_activity" ADD CONSTRAINT "card_activity_relatedCardId_card_id_fk" FOREIGN KEY ("relatedCardId") REFERENCES "public"."card"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "card" ADD CONSTRAINT "card_completedBy_user_id_fk" FOREIGN KEY ("completedBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "card_due_date_idx" ON "card" USING btree ("dueDate");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "card_completed_at_idx" ON "card" USING btree ("completedAt");