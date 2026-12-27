CREATE TABLE "offres" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"commercant_id" uuid NOT NULL,
	"titre" varchar(60) NOT NULL,
	"titre_ar" varchar(60),
	"details" varchar(280),
	"details_ar" varchar(280),
	"debut_le" timestamp with time zone NOT NULL,
	"fin_le" timestamp with time zone NOT NULL,
	"cree_par_employe_id" uuid,
	"retiree_le" timestamp with time zone,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offre_dates" CHECK ("offres"."fin_le" > "offres"."debut_le")
);
--> statement-breakpoint
ALTER TABLE "cartes" ADD COLUMN "accord_offres" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cartes" ADD COLUMN "accord_offres_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "offres" ADD CONSTRAINT "offres_commercant_id_commercants_id_fk" FOREIGN KEY ("commercant_id") REFERENCES "public"."commercants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offres" ADD CONSTRAINT "offres_cree_par_employe_id_employes_id_fk" FOREIGN KEY ("cree_par_employe_id") REFERENCES "public"."employes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "offres_commercant_id_fin_le_index" ON "offres" USING btree ("commercant_id","fin_le");--> statement-breakpoint
-- Reprise : l'accord donné à l'inscription valait pour le commerce du formulaire,
-- c'est-à-dire la carte créée en même temps que le client (même transaction).
UPDATE "cartes" SET "accord_offres" = true, "accord_offres_le" = cl."accord_marketing_le"
  FROM "clients" cl
 WHERE cl."id" = "cartes"."client_id" AND cl."accord_marketing" = true
   AND abs(extract(epoch FROM "cartes"."cree_le" - cl."accord_marketing_le")) < 5;
