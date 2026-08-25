CREATE TABLE "audit_links" (
	"id" text PRIMARY KEY NOT NULL,
	"audit_id" text NOT NULL,
	"source_page_id" text NOT NULL,
	"source_url" text NOT NULL,
	"target_url" text NOT NULL,
	"anchor" text,
	"is_internal" boolean DEFAULT true NOT NULL,
	"is_nofollow" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rank_check_runs" ADD COLUMN "provider" text DEFAULT 'dataforseo' NOT NULL;--> statement-breakpoint
ALTER TABLE "rank_tracking_keywords" ADD COLUMN "target_url" text;--> statement-breakpoint
ALTER TABLE "audit_pages" ADD COLUMN "script_count" integer;--> statement-breakpoint
ALTER TABLE "audit_links" ADD CONSTRAINT "audit_links_audit_id_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."audits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_links" ADD CONSTRAINT "audit_links_source_page_id_audit_pages_id_fk" FOREIGN KEY ("source_page_id") REFERENCES "public"."audit_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_links_audit_target_idx" ON "audit_links" USING btree ("audit_id","target_url");--> statement-breakpoint
CREATE INDEX "audit_links_source_page_id_idx" ON "audit_links" USING btree ("source_page_id");