CREATE TABLE "wallet_notifications" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"carte_id" uuid NOT NULL,
	"offre_id" uuid NOT NULL,
	"envoyee_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_synchro" (
	"ressource" varchar(200) PRIMARY KEY NOT NULL,
	"empreinte" varchar(64) NOT NULL,
	"synchro_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cartes" ADD COLUMN "wallet_demandee_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wallet_notifications" ADD CONSTRAINT "wallet_notifications_carte_id_cartes_id_fk" FOREIGN KEY ("carte_id") REFERENCES "public"."cartes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_notifications" ADD CONSTRAINT "wallet_notifications_offre_id_offres_id_fk" FOREIGN KEY ("offre_id") REFERENCES "public"."offres"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_notifications_carte_id_offre_id_index" ON "wallet_notifications" USING btree ("carte_id","offre_id");