CREATE TABLE "logos_commerces" (
	"commercant_id" uuid PRIMARY KEY NOT NULL,
	"image" "bytea" NOT NULL,
	"vignette" "bytea" NOT NULL,
	"modifie_le" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "commercants" ADD COLUMN "couleur" varchar(20) DEFAULT 'emeraude' NOT NULL;--> statement-breakpoint
ALTER TABLE "commercants" ADD COLUMN "logo_version" varchar(16);--> statement-breakpoint
ALTER TABLE "logos_commerces" ADD CONSTRAINT "logos_commerces_commercant_id_commercants_id_fk" FOREIGN KEY ("commercant_id") REFERENCES "public"."commercants"("id") ON DELETE cascade ON UPDATE no action;