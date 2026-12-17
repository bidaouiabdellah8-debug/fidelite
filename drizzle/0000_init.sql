CREATE TYPE "public"."formule" AS ENUM('decouverte', 'standard', 'pro');--> statement-breakpoint
CREATE TYPE "public"."langue" AS ENUM('fr', 'ar');--> statement-breakpoint
CREATE TYPE "public"."mode_gain" AS ENUM('montant', 'visite');--> statement-breakpoint
CREATE TYPE "public"."role_employe" AS ENUM('patron', 'serveur');--> statement-breakpoint
CREATE TYPE "public"."statut_commercant" AS ENUM('essai', 'actif', 'suspendu');--> statement-breakpoint
CREATE TYPE "public"."statut_echange" AS ENUM('en_attente', 'valide', 'annule', 'expire');--> statement-breakpoint
CREATE TYPE "public"."statut_paiement" AS ENUM('gratuit', 'en_attente', 'paye', 'en_retard');--> statement-breakpoint
CREATE TYPE "public"."type_commerce" AS ENUM('cafe', 'boulangerie', 'coiffeur', 'snack', 'lavage_auto', 'restaurant', 'boutique', 'autre');--> statement-breakpoint
CREATE TYPE "public"."type_mouvement" AS ENUM('gain', 'echange', 'annulation', 'bonus', 'expiration', 'ajustement');--> statement-breakpoint
CREATE TABLE "abonnements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"commercant_id" uuid NOT NULL,
	"formule" "formule" NOT NULL,
	"debut" date NOT NULL,
	"fin" date,
	"montant_dh" numeric(10, 2) DEFAULT '0' NOT NULL,
	"statut_paiement" "statut_paiement" DEFAULT 'en_attente' NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "boutiques" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"commercant_id" uuid NOT NULL,
	"nom" varchar(120),
	"adresse" text,
	"latitude" double precision,
	"longitude" double precision,
	"active" boolean DEFAULT true NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cartes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"commercant_id" uuid NOT NULL,
	"solde" integer DEFAULT 0 NOT NULL,
	"derniere_visite_le" timestamp with time zone,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "solde_non_negatif" CHECK ("cartes"."solde" >= 0)
);
--> statement-breakpoint
CREATE TABLE "clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"telephone" varchar(16) NOT NULL,
	"prenom" varchar(80),
	"langue" "langue" DEFAULT 'fr' NOT NULL,
	"accord_marketing" boolean DEFAULT false NOT NULL,
	"accord_marketing_le" timestamp with time zone,
	"telephone_verifie_le" timestamp with time zone,
	"bloque" boolean DEFAULT false NOT NULL,
	"inscrit_le" timestamp with time zone DEFAULT now() NOT NULL,
	"supprime_le" timestamp with time zone,
	CONSTRAINT "clients_telephone_unique" UNIQUE("telephone")
);
--> statement-breakpoint
CREATE TABLE "commercants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nom" varchar(120) NOT NULL,
	"slug" varchar(80) NOT NULL,
	"ville" varchar(80) NOT NULL,
	"quartier" varchar(80),
	"type" "type_commerce" DEFAULT 'cafe' NOT NULL,
	"formule" "formule" DEFAULT 'decouverte' NOT NULL,
	"statut" "statut_commercant" DEFAULT 'essai' NOT NULL,
	"telephone_contact" varchar(16),
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commercants_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "echanges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"carte_id" uuid NOT NULL,
	"recompense_id" uuid NOT NULL,
	"prix_points" integer NOT NULL,
	"statut" "statut_echange" DEFAULT 'en_attente' NOT NULL,
	"code_confirmation" varchar(8),
	"expire_le" timestamp with time zone NOT NULL,
	"valide_par_employe_id" uuid,
	"valide_le" timestamp with time zone,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"boutique_id" uuid NOT NULL,
	"nom" varchar(80) NOT NULL,
	"pin_hash" text NOT NULL,
	"role" "role_employe" DEFAULT 'serveur' NOT NULL,
	"actif" boolean DEFAULT true NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"acteur" varchar(80) NOT NULL,
	"action" varchar(80) NOT NULL,
	"cible" varchar(120),
	"details" jsonb,
	"adresse_ip" "inet",
	"appareil" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mouvements" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"carte_id" uuid NOT NULL,
	"type" "type_mouvement" NOT NULL,
	"points" integer NOT NULL,
	"montant_dh" numeric(10, 2),
	"employe_id" uuid,
	"boutique_id" uuid,
	"annule_mouvement_id" bigint,
	"echange_id" uuid,
	"cle_unique" varchar(64) NOT NULL,
	"note" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mouvements_cleUnique_unique" UNIQUE("cle_unique"),
	CONSTRAINT "points_non_nuls" CHECK ("mouvements"."points" <> 0),
	CONSTRAINT "signe_coherent" CHECK (("mouvements"."type" IN ('gain','bonus') AND "mouvements"."points" > 0)
       OR ("mouvements"."type" IN ('echange','expiration') AND "mouvements"."points" < 0)
       OR "mouvements"."type" IN ('annulation','ajustement'))
);
--> statement-breakpoint
CREATE TABLE "recompenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"commercant_id" uuid NOT NULL,
	"nom" varchar(120) NOT NULL,
	"nom_ar" varchar(120),
	"photo_url" text,
	"prix_points" integer NOT NULL,
	"actif" boolean DEFAULT true NOT NULL,
	"stock" integer,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prix_positif" CHECK ("recompenses"."prix_points" > 0)
);
--> statement-breakpoint
CREATE TABLE "regles_points" (
	"commercant_id" uuid PRIMARY KEY NOT NULL,
	"mode" "mode_gain" DEFAULT 'montant' NOT NULL,
	"points_par_dirham" numeric(6, 2) DEFAULT '1' NOT NULL,
	"points_par_visite" integer DEFAULT 1 NOT NULL,
	"minimum_achat_dh" numeric(10, 2) DEFAULT '5' NOT NULL,
	"plafond_ticket_dh" numeric(10, 2) DEFAULT '500' NOT NULL,
	"plafond_points_jour" integer DEFAULT 500 NOT NULL,
	"delai_entre_gains_minutes" integer DEFAULT 10 NOT NULL,
	"validite_mois" integer DEFAULT 12 NOT NULL,
	"rappel_expiration_jours" integer DEFAULT 14 NOT NULL,
	"bonus_bienvenue" integer DEFAULT 20 NOT NULL,
	"mis_a_jour_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "regles_positives" CHECK ("regles_points"."points_par_dirham" > 0 AND "regles_points"."points_par_visite" > 0 AND "regles_points"."validite_mois" > 0)
);
--> statement-breakpoint
ALTER TABLE "abonnements" ADD CONSTRAINT "abonnements_commercant_id_commercants_id_fk" FOREIGN KEY ("commercant_id") REFERENCES "public"."commercants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boutiques" ADD CONSTRAINT "boutiques_commercant_id_commercants_id_fk" FOREIGN KEY ("commercant_id") REFERENCES "public"."commercants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cartes" ADD CONSTRAINT "cartes_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cartes" ADD CONSTRAINT "cartes_commercant_id_commercants_id_fk" FOREIGN KEY ("commercant_id") REFERENCES "public"."commercants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "echanges" ADD CONSTRAINT "echanges_carte_id_cartes_id_fk" FOREIGN KEY ("carte_id") REFERENCES "public"."cartes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "echanges" ADD CONSTRAINT "echanges_recompense_id_recompenses_id_fk" FOREIGN KEY ("recompense_id") REFERENCES "public"."recompenses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "echanges" ADD CONSTRAINT "echanges_valide_par_employe_id_employes_id_fk" FOREIGN KEY ("valide_par_employe_id") REFERENCES "public"."employes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employes" ADD CONSTRAINT "employes_boutique_id_boutiques_id_fk" FOREIGN KEY ("boutique_id") REFERENCES "public"."boutiques"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mouvements" ADD CONSTRAINT "mouvements_carte_id_cartes_id_fk" FOREIGN KEY ("carte_id") REFERENCES "public"."cartes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mouvements" ADD CONSTRAINT "mouvements_employe_id_employes_id_fk" FOREIGN KEY ("employe_id") REFERENCES "public"."employes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mouvements" ADD CONSTRAINT "mouvements_boutique_id_boutiques_id_fk" FOREIGN KEY ("boutique_id") REFERENCES "public"."boutiques"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mouvements" ADD CONSTRAINT "mouvements_annule_mouvement_id_mouvements_id_fk" FOREIGN KEY ("annule_mouvement_id") REFERENCES "public"."mouvements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mouvements" ADD CONSTRAINT "mouvements_echange_id_echanges_id_fk" FOREIGN KEY ("echange_id") REFERENCES "public"."echanges"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recompenses" ADD CONSTRAINT "recompenses_commercant_id_commercants_id_fk" FOREIGN KEY ("commercant_id") REFERENCES "public"."commercants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regles_points" ADD CONSTRAINT "regles_points_commercant_id_commercants_id_fk" FOREIGN KEY ("commercant_id") REFERENCES "public"."commercants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "abonnements_commercant_id_index" ON "abonnements" USING btree ("commercant_id");--> statement-breakpoint
CREATE INDEX "boutiques_commercant_id_index" ON "boutiques" USING btree ("commercant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cartes_client_id_commercant_id_index" ON "cartes" USING btree ("client_id","commercant_id");--> statement-breakpoint
CREATE INDEX "cartes_commercant_id_index" ON "cartes" USING btree ("commercant_id");--> statement-breakpoint
CREATE INDEX "echanges_carte_id_index" ON "echanges" USING btree ("carte_id");--> statement-breakpoint
CREATE INDEX "echanges_statut_expire_le_index" ON "echanges" USING btree ("statut","expire_le");--> statement-breakpoint
CREATE INDEX "employes_boutique_id_index" ON "employes" USING btree ("boutique_id");--> statement-breakpoint
CREATE INDEX "journal_cree_le_index" ON "journal" USING btree ("cree_le");--> statement-breakpoint
CREATE INDEX "journal_acteur_index" ON "journal" USING btree ("acteur");--> statement-breakpoint
CREATE INDEX "mouvements_carte_id_cree_le_index" ON "mouvements" USING btree ("carte_id","cree_le");--> statement-breakpoint
CREATE INDEX "mouvements_employe_id_cree_le_index" ON "mouvements" USING btree ("employe_id","cree_le");--> statement-breakpoint
CREATE UNIQUE INDEX "mouvements_une_annulation_par_mouvement" ON "mouvements" USING btree ("annule_mouvement_id") WHERE "mouvements"."annule_mouvement_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "recompenses_commercant_id_index" ON "recompenses" USING btree ("commercant_id");